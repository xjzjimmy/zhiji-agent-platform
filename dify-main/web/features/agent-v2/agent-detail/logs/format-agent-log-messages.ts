import type { AgentLogMessageItemResponse } from '@dify/contracts/api/console/agent/types.gen'
import type { IChatItem } from '@/app/components/base/chat/chat/type'

export function formatAgentLogMessages({
  conversationId,
  formatLogTime,
  messages,
}: {
  conversationId: string
  formatLogTime: (value: number) => string
  messages: AgentLogMessageItemResponse[]
}) {
  const chatList: IChatItem[] = []

  messages.forEach((message) => {
    const userFeedback = message.feedbacks?.find((feedback) => feedback.from_source === 'user')
    const adminFeedback = message.feedbacks?.find((feedback) => feedback.from_source === 'admin')
    chatList.push({
      id: `question-${message.id}`,
      content: message.query,
      isAnswer: false,
      parentMessageId: undefined,
    })
    chatList.push({
      id: message.id,
      content: message.answer || message.error || '',
      conversationId,
      feedback: userFeedback,
      adminFeedback,
      feedbackDisabled: !message.feedback_enabled,
      input: {
        inputs: {
          query: message.query,
        },
        query: message.query,
      },
      isAnswer: true,
      log: [
        { role: 'user', text: message.query },
        { role: 'assistant', text: message.answer || message.error || '' },
      ],
      more: {
        latency: message.latency.toFixed(2),
        time: formatLogTime(message.created_at ?? message.updated_at ?? 0),
        tokens: message.total_tokens,
      },
      parentMessageId: `question-${message.id}`,
    })
  })

  return chatList
}
