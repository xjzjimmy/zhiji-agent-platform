'use client'

import type {
  MessageDetailResponse,
  Parameters as PublishedParameters,
} from '@dify/contracts/api/console/agent/types.gen'
import type { InputForm } from '@/app/components/base/chat/chat/type'
import type { ChatItemInTree, Inputs } from '@/app/components/base/chat/types'
import { Button } from '@langgenius/dify-ui/button'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Chat from '@/app/components/base/chat/chat'
import { ChatInputFields } from '@/app/components/base/chat/chat-with-history/inputs-form/content'
import { AgentRosterResponseContent } from '@/app/components/base/chat/chat/answer/agent-roster-response-content'
import { useChat } from '@/app/components/base/chat/chat/hooks'
import { getLastAnswer } from '@/app/components/base/chat/utils'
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

async function loadHistory(agentId: string, conversationId: string, signal: AbortSignal) {
  const pages: MessageDetailResponse[][] = []
  let cursor: string | undefined
  do {
    const page = await consoleClient.agent.byAgentId.workbench.messages.get(
      {
        params: { agent_id: agentId },
        query: { conversation_id: conversationId, first_id: cursor, limit: 100 },
      },
      { signal },
    )
    pages.push(page.data)
    cursor = page.has_more ? page.data[0]?.id : undefined
  } while (cursor)
  const messages = pages.reverse().flat()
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
  return { tree: getFormattedAgentDebugChatTree(messages), inputs }
}

export function WorkbenchChat(props: WorkbenchChatProps) {
  const { t } = useTranslation(['agentV2', 'common'])
  // The parent remounts on explicit navigation. Assigning an ID to the first turn must preserve its stream.
  const [initialId] = useState(props.conversationId)
  const history = useQuery(
    queryOptions({
      queryKey: [
        ...consoleQuery.agent.byAgentId.workbench.messages.get.key(),
        props.agentId,
        initialId,
        'history',
      ],
      queryFn: ({ signal }) => loadHistory(props.agentId, initialId!, signal),
      enabled: !!initialId,
      refetchOnWindowFocus: false,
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
