import { useIsNarrow } from '../../hooks/useIsNarrow'
import type { SummaryRevision } from '../../hooks/useConversationSummary'
import ConversationLevelControl from './ConversationLevelControl'
import SummaryBar from './SummaryBar'

interface ConversationToolsProps {
  conversationId: number
  revision?: SummaryRevision
}

/** The bar under the chat header. On a phone it also has the level, so that the header is one row. */
export default function ConversationTools(props: ConversationToolsProps) {
  const isNarrow = useIsNarrow()
  return <SummaryBar {...props}>{isNarrow && <ConversationLevelControl />}</SummaryBar>
}
