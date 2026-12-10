// zhiji-workspace lets a host operator review and run one workspace file request.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxRequestBytes = 512 << 10
	maxContentBytes = 64 << 10
	maxEntries      = 256
)

type request struct {
	ID             string          `json:"id"`
	TenantID       string          `json:"tenant_id"`
	UserID         string          `json:"user_id"`
	ConversationID string          `json:"conversation_id"`
	Operation      string          `json:"operation"`
	Path           string          `json:"path"`
	Reason         string          `json:"reason"`
	Content        json.RawMessage `json:"content"`
	ExpiresAt      int64           `json:"expires_at"`
}

type result struct {
	Status    string    `json:"status"`
	Content   *string   `json:"content,omitempty"`
	Entries   *[]string `json:"entries,omitempty"`
	Truncated bool      `json:"truncated,omitempty"`
	Error     string    `json:"error,omitempty"`
	Path      string    `json:"path,omitempty"`
}

func main() {
	queueDir := flag.String("queue", "", "trusted shared approval directory")
	workspaceDir := flag.String("workspace", "", "host workspace directory to authorize")
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "Usage: zhiji-workspace -queue DIR -workspace DIR REQUEST_ID")
		flag.PrintDefaults()
	}
	flag.Parse()
	if *queueDir == "" || *workspaceDir == "" || flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(*queueDir, *workspaceDir, flag.Arg(0), os.Stdin, os.Stdout, time.Now); err != nil {
		fmt.Fprintf(os.Stderr, "zhiji-workspace: %v\n", err)
		os.Exit(1)
	}
}

func run(queueDir, workspaceDir, id string, input io.Reader, output io.Writer, now func() time.Time) error {
	if _, err := hex.DecodeString(id); len(id) != 32 || id != strings.ToLower(id) || err != nil {
		return errors.New("request ID must be 32 lowercase hexadecimal characters")
	}
	queue, err := os.OpenRoot(queueDir)
	if err != nil {
		return fmt.Errorf("open approval directory: %w", err)
	}
	defer queue.Close()

	claimName := id + ".claim"
	resultName := id + ".result.json"
	for _, name := range []string{claimName, resultName} {
		if _, err := queue.Lstat(name); !errors.Is(err, fs.ErrNotExist) {
			if err != nil {
				return fmt.Errorf("check request status: %w", err)
			}
			return errors.New("request has already been claimed")
		}
	}
	req, name, content, err := loadRequest(queue, id)
	if err != nil {
		return err
	}
	if now().Unix() >= req.ExpiresAt {
		return errors.New("request has expired")
	}

	workspacePath, err := filepath.Abs(workspaceDir)
	if err != nil {
		return fmt.Errorf("resolve workspace: %w", err)
	}
	workspace, err := os.OpenRoot(workspacePath)
	if err != nil {
		return fmt.Errorf("open workspace: %w", err)
	}
	defer workspace.Close()

	if _, err := fmt.Fprintf(output, "Workspace: %q\nRequest: %q\nTenant: %q\nUser: %q\nConversation: %q\nOperation: %q\nPath: %q\nReason: %q\nExpires at: %s\n",
		workspacePath, req.ID, req.TenantID, req.UserID, req.ConversationID, req.Operation,
		req.Path, req.Reason, time.Unix(req.ExpiresAt, 0).UTC().Format(time.RFC3339)); err != nil {
		return err
	}
	if req.Operation == "write" {
		if _, err := fmt.Fprintf(output, "Content: %q\n", content); err != nil {
			return err
		}
	}
	if _, err := fmt.Fprint(output, "Type 'allow' to approve once, or 'deny' to reject: "); err != nil {
		return err
	}
	scanner := bufio.NewScanner(input)
	if !scanner.Scan() {
		return errors.New("request needs an explicit allow or deny decision")
	}
	decision := strings.TrimSpace(scanner.Text())
	if decision != "allow" && decision != "deny" {
		return errors.New("request needs an explicit allow or deny decision")
	}
	if now().Unix() >= req.ExpiresAt {
		return errors.New("request expired before the decision")
	}

	claim, err := queue.OpenFile(claimName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o640)
	if errors.Is(err, fs.ErrExist) {
		return errors.New("request has already been claimed")
	}
	if err != nil {
		return fmt.Errorf("claim approval request: %w", err)
	}
	if err := claim.Close(); err != nil {
		return fmt.Errorf("claim approval request: %w", err)
	}

	outcome := result{Status: "denied"}
	if decision == "allow" {
		outcome, err = execute(workspace, req, name, content)
		if err != nil {
			outcome = result{Status: "failed", Error: err.Error()}
		}
	}
	encoded, encodeErr := json.Marshal(outcome)
	if encodeErr != nil {
		return fmt.Errorf("encode approval result: %w", encodeErr)
	}
	// The private queue directory controls who can reach results. The backend
	// and the operator can use different accounts and groups on the host.
	if publishErr := writeAtomic(queue, resultName, encoded, 0o644); publishErr != nil {
		return fmt.Errorf("publish approval result: %w", publishErr)
	}
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(output, "\nRequest %s.\n", outcome.Status)
	return err
}

func loadRequest(queue *os.Root, id string) (request, string, string, error) {
	var req request
	data, err := readRegular(queue, id+".request.json", maxRequestBytes)
	if err != nil {
		return req, "", "", fmt.Errorf("read approval request: %w", err)
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if !utf8.Valid(data) || decoder.Decode(&req) != nil || decoder.Decode(new(any)) != io.EOF {
		return req, "", "", errors.New("invalid approval request JSON")
	}
	if req.ID != id || req.TenantID == "" || req.UserID == "" || req.ConversationID == "" || req.Reason == "" {
		return req, "", "", errors.New("approval request is missing identity or reason")
	}
	if len(req.Path) > 512 || strings.ContainsAny(req.Path, "\\:\x00") || (req.Path == "." && req.Operation != "list") {
		return req, "", "", errors.New("request path must be relative to the workspace")
	}
	name, err := filepath.Localize(req.Path)
	if err != nil {
		return req, "", "", errors.New("request path must be relative to the workspace")
	}
	var content string
	switch req.Operation {
	case "write":
		if len(req.Content) == 0 || req.Content[0] != '"' || json.Unmarshal(req.Content, &content) != nil || len(content) > maxContentBytes {
			return req, "", "", errors.New("write request must contain at most 64 KiB of UTF-8 text")
		}
	case "list", "read":
		if string(req.Content) != "null" {
			return req, "", "", errors.New("list and read requests require null content")
		}
	default:
		return req, "", "", errors.New("unsupported workspace operation")
	}
	return req, name, content, nil
}

func execute(workspace *os.Root, req request, name, content string) (result, error) {
	outcome := result{Status: "completed"}
	switch req.Operation {
	case "list":
		entries, truncated, err := listDirectory(workspace, name)
		if err != nil {
			return result{}, workspaceError("list directory", err)
		}
		outcome.Entries = &entries
		outcome.Truncated = truncated
	case "read":
		data, err := readRegular(workspace, name, maxContentBytes)
		if err != nil {
			return result{}, workspaceError("read file", err)
		}
		if !utf8.Valid(data) {
			return result{}, errors.New("file is not UTF-8 text")
		}
		text := string(data)
		outcome.Content = &text
	case "write":
		if err := writeWorkspaceFile(workspace, name, content); err != nil {
			return result{}, workspaceError("write file", err)
		}
		outcome.Path = req.Path
	}
	return outcome, nil
}

func listDirectory(workspace *os.Root, name string) ([]string, bool, error) {
	dir, err := workspace.OpenRoot(name)
	if err != nil {
		return nil, false, err
	}
	defer dir.Close()
	file, err := dir.Open(".")
	if err != nil {
		return nil, false, err
	}
	defer file.Close()
	entries, err := file.ReadDir(maxEntries + 1)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, false, err
	}
	truncated := len(entries) > maxEntries
	if truncated {
		entries = entries[:maxEntries]
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	sort.Strings(names)
	return names, truncated, nil
}

func readRegular(root *os.Root, name string, limit int64) ([]byte, error) {
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("expected a regular file")
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !opened.Mode().IsRegular() || !os.SameFile(info, opened) {
		return nil, errors.New("file changed while being opened")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("file exceeds %d bytes", limit)
	}
	return data, nil
}

func writeWorkspaceFile(root *os.Root, name, content string) error {
	parent, err := root.OpenRoot(filepath.Dir(name))
	if err != nil {
		return err
	}
	defer parent.Close()
	base := filepath.Base(name)
	mode := fs.FileMode(0o600)
	info, err := parent.Lstat(base)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case err != nil:
		return err
	case !info.Mode().IsRegular():
		return errors.New("expected a regular file")
	default:
		mode = info.Mode().Perm()
	}
	return writeAtomic(parent, base, []byte(content), mode)
}

func writeAtomic(root *os.Root, name string, data []byte, mode fs.FileMode) error {
	tempName := ".zhiji-workspace-" + rand.Text()
	file, err := root.OpenFile(tempName, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	defer root.Remove(tempName)
	_, writeErr := file.Write(data)
	modeErr := file.Chmod(mode)
	closeErr := file.Close()
	if err := errors.Join(writeErr, modeErr, closeErr); err != nil {
		return err
	}
	return root.Rename(tempName, name)
}

func workspaceError(action string, err error) error {
	for {
		switch e := err.(type) {
		case *os.PathError:
			err = e.Err
		case *os.LinkError:
			err = e.Err
		default:
			return fmt.Errorf("%s: %w", action, err)
		}
	}
}
