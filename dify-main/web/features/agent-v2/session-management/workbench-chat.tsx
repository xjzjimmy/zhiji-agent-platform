'use client'

import type {
  MessageDetailResponse,
  Parameters as PublishedParameters,
} from '@dify/contracts/api/console/agent/types.gen'
import type { InputForm } from '@/app/components/base/chat/chat/type'
import type { ChatItemInTree, Inputs } from '@/app/components/base/chat/types'
import { Button } from '@langgenius/dify-ui/button'
import { skipToken, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Chat from '@/app/components/base/chat/chat'
import { ChatInputFields } from '@/app/components/base/chat/chat-with-history/inputs-form/content'
import { AgentRosterResponseContent } from '@/app/components/base/chat/chat/answer/agent-roster-response-content'
import { useChat } from '@/app/components/base/chat/chat/hooks'
import { getLastAnswer, getThreadMessages } from '@/app/components/base/chat/utils'
import { LoadingPlaceholder } from '@/app/components/base/loading-placeholder'
import { InputVarType } from '@/app/components/workflow/types'
import { consoleClient, consoleQuery } from '@/service/console'
import { buildChatConfig, toAgentChatFileUploadConfig } from '../agent-editor/preview/chat-config'
import { getFormattedAgentDebugChatTree } from '../agent-editor/preview/chat-history'

type WorkbenchChatProps = {
  agentId: string
  agentName: string
  conversationId?: string | null
  onConversationIdChange: (id: string) => void
  onConversationComplete?: (id: string) => void
}

// A disconnected stream can leave a normal, empty message even after the worker exits.
// Only recent activity on the latest turn should delay mounting the editable chat.
function isPendingTurn(message: MessageDetailResponse | undefined, fetchedAt: number) {
  if (
    !message ||
    message.status !== 'normal' ||
    message.error ||
    message.answer?.trim() ||
    message.answer_tokens ||
    message.message_tokens ||
    message.provider_response_latency ||
    message.extra_contents?.length ||
    message.message_files?.some((file) => file.belongs_to === 'assistant')
  )
    return false

  const lastActivity = (message.agent_thoughts ?? []).reduce(
    (latest, thought) => Math.max(latest, thought.created_at ?? 0),
    message.created_at ?? 0,
  )
  const age = fetchedAt - lastActivity * 1000
  return lastActivity > 0 && age >= -30_000 && age < 5 * 60_000
}

function formatHistory({ data: messages }: { data: MessageDetailResponse[] }) {
  const inputs: Inputs = {}
  for (const [name, value] of Object.entries(messages.at(-1)?.inputs ?? {})) {
    if (
      typeof value === 'boolean' ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      (typeof value === 'object' && value !== null)
    )
      inputs[name] = value
  }
  return { tree: getFormattedAgentDebugChatTree(messages), inputs, latest: messages.at(-1) }
}

export function WorkbenchChat(props: WorkbenchChatProps) {
  const { t } = useTranslation(['agentV2', 'common'])
  // The parent remounts on explicit navigation. Assigning an ID to the first turn must preserve its stream.
  const [initialId] = useState(props.conversationId)
  const history = useQuery(
    consoleQuery.agent.byAgentId.workbench.messages.get.queryOptions({
      input: initialId
        ? {
            params: { agent_id: props.agentId },
            query: { conversation_id: initialId, full_history: true },
          }
        : skipToken,
      select: formatHistory,
      refetchInterval: ({ state }) =>
        isPendingTurn(state.data?.data.at(-1), state.dataUpdatedAt) ? 5000 : false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      gcTime: 0,
    }),
  )
  const parameters = useQuery(
    consoleQuery.agent.byAgentId.workbench.parameters.get.queryOptions({
      input: { params: { agent_id: props.agentId } },
    }),
  )
  if ((!initialId && parameters.isPending) || (initialId && history.isPending))
    return <LoadingPlaceholder className="h-full" />
  if (initialId ? history.isError : parameters.isError) {
    return (
      <div role="alert" className="flex items-center justify-center gap-2 p-3">
        {t(($) => $['agentDetail.logs.loadFailed'])}
        <Button onClick={() => void (initialId ? history.refetch() : parameters.refetch())}>
          {t(($) => $['operation.retry'], { ns: 'common' })}
        </Button>
      </div>
    )
  }
  // useChat owns its initial tree and live stream. Render fresh snapshots until the
  // recovered turn settles, without replacing the tree or draft of a local stream.
  if (initialId && history.data && isPendingTurn(history.data.latest, history.dataUpdatedAt)) {
    return (
      <Chat
        chatList={getThreadMessages(history.data.tree)}
        isResponding
        noStopResponding
        inputDisabled
        sendButtonLoading
        disableFeedback
        sessionAppearance={{ agentName: props.agentName }}
        renderAgentContent={(response) => (
          <AgentRosterResponseContent {...response} sessionAppearance />
        )}
      />
    )
  }
  return (
    <PublishedConversation
      {...props}
      conversationId={initialId}
      history={history.data?.tree ?? []}
      initialInputs={history.data?.inputs ?? {}}
      parameters={parameters.data}
    />
  )
}

function getInputFields(forms: PublishedParameters['user_input_form']): InputForm[] {
  return forms.flatMap((form) => {
    const fields = Object.entries(form)
    return fields.flatMap(([type, field]) => {
      if (
        type !== InputVarType.textInput &&
        type !== InputVarType.number &&
        type !== InputVarType.checkbox &&
        type !== InputVarType.paragraph
      )
        return []
      return [{ ...field, type, required: !!field.required, hide: !!field.hide }]
    })
  })
}

function PublishedConversation({
  agentId,
  agentName,
  conversationId,
  history,
  initialInputs,
  parameters,
  onConversationIdChange,
  onConversationComplete,
}: WorkbenchChatProps & {
  history: ChatItemInTree[]
  initialInputs: Inputs
  parameters?: PublishedParameters
}) {
  const { t } = useTranslation(['agentV2'])
  const fields = getInputFields(conversationId ? [] : (parameters?.user_input_form ?? []))
  const fileUpload = parameters?.file_upload
  const config = fileUpload
    ? {
        ...buildChatConfig({ prompt: '' }),
        file_upload: toAgentChatFileUploadConfig({
          ...fileUpload,
          image: undefined,
          fileUploadConfig: parameters.system_parameters,
        }),
      }
    : undefined
  const [inputs, setInputs] = useState<Inputs>(() => ({
    ...Object.fromEntries(fields.map((field) => [field.variable, field.default])),
    ...initialInputs,
  }))
  const { chatList, handleSend, handleStop, isResponding, setTargetMessageId } = useChat(
    undefined,
    { inputs, inputsForm: fields },
    history,
    (taskId) =>
      consoleClient.agent.byAgentId.workbench.chatMessages.byTaskId.stop.post({
        params: { agent_id: agentId, task_id: taskId },
      }),
    undefined,
    undefined,
    conversationId ?? undefined,
    { isNewAgent: true },
  )
  return (
    <Chat
      chatList={chatList}
      config={config}
      isResponding={isResponding}
      sendButtonLoading={isResponding}
      onStopResponding={() => void handleStop()}
      onSend={(query, files) =>
        handleSend(
          `agent/${agentId}/workbench/chat-messages`,
          {
            query,
            inputs,
            files,
            parent_message_id: getLastAnswer(chatList)?.id,
          },
          {
            onConversationComplete: (id) => {
              if (!id) return
              onConversationIdChange(id)
              onConversationComplete?.(id)
            },
          },
        )
      }
      inputs={inputs}
      inputsForm={fields}
      chatNode={
        !chatList.length && fields.length > 0 ? (
          <div className="mx-auto max-w-2xl px-4 py-4">
            <ChatInputFields
              inputsForms={fields}
              inputsFormValue={inputs}
              handleFormChange={(variable, value) =>
                setInputs((current) => ({ ...current, [variable]: value ?? '' }))
              }
            />
          </div>
        ) : undefined
      }
      inputPlaceholder={t(($) => $['agentDetail.configure.preview.inputPlaceholder'], {
        name: agentName,
      })}
      inputPlaceholderBotName={agentName}
      sessionAppearance={{ agentName }}
      switchSibling={setTargetMessageId}
      disableFeedback
      renderAgentContent={(response) => (
        <AgentRosterResponseContent {...response} sessionAppearance />
      )}
    />
  )
}
