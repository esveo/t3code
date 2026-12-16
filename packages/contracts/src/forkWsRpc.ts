import * as RpcGroup from "effect/rpc/RpcGroup";

import { WsAgentTimeSummaryRpc } from "./agentTime.ts";
import { WsCitationRepliesSuggestRpc } from "./citationReplies.ts";
import {
  WsEsveoNotionConnectRpc,
  WsEsveoNotionDisconnectRpc,
  WsEsveoNotionFileUrlRpc,
  WsEsveoNotionPageRefsRpc,
  WsEsveoNotionPageRpc,
  WsEsveoNotionStatusRpc,
} from "./esveoNotion.ts";
import { WsForkInstructionsReadRpc, WsForkInstructionsWriteRpc } from "./forkInstructions.ts";
import { WsForkNotesActRpc, WsForkNotesSubscribeRpc } from "./forkNotes.ts";
import {
  WsProviderSubagentStopRpc,
  WsProviderSubagentTargetRpc,
} from "./providerSubagentControl.ts";
import {
  WsThreadCoordinatorsSetRpc,
  WsThreadCoordinatorsSubscribeRpc,
} from "./threadCoordinators.ts";
import { WsThreadDecisionsActRpc, WsThreadDecisionsSubscribeRpc } from "./threadDecisions.ts";
import { WsThreadImagesListRpc } from "./threadImages.ts";
import {
  WsVoiceCallConnectRpc,
  WsVoiceCallHangUpRpc,
  WsVoiceCallPauseRpc,
  WsVoiceCallSetTargetRpc,
  WsVoiceCallSubscribeRpc,
  WsVoiceCallThreadSpansRpc,
  WsVoiceCallUsageRpc,
} from "./voiceCall.ts";

/**
 * Fork: esveo code's own WebSocket methods. `WsRpcGroup` merges them in, so
 * clients see one group. The server builds their handlers as a group of their
 * own: one handler map over every method is more than TypeScript can type.
 */
export const ForkWsRpcGroup = RpcGroup.make(
  // Decisions a coordinator asks the user for.
  WsThreadDecisionsSubscribeRpc,
  WsThreadDecisionsActRpc,
  // Notes and todos in the Notes tab.
  WsForkNotesSubscribeRpc,
  WsForkNotesActRpc,
  // Instruction files in the Instructions tab.
  WsForkInstructionsReadRpc,
  WsForkInstructionsWriteRpc,
  // Which coordinator a thread reports to.
  WsThreadCoordinatorsSubscribeRpc,
  WsThreadCoordinatorsSetRpc,
  // Voice call with GPT-Live.
  WsVoiceCallSubscribeRpc,
  WsVoiceCallConnectRpc,
  WsVoiceCallSetTargetRpc,
  WsVoiceCallPauseRpc,
  WsVoiceCallHangUpRpc,
  WsVoiceCallUsageRpc,
  WsVoiceCallThreadSpansRpc,
  // Stop and message a provider subagent from its thread.
  WsProviderSubagentTargetRpc,
  WsProviderSubagentStopRpc,
  // Where agents spend their time (Usage page).
  WsAgentTimeSummaryRpc,
  // The Images tab in the right panel.
  WsThreadImagesListRpc,
  // The Notion page viewer.
  WsEsveoNotionStatusRpc,
  WsEsveoNotionConnectRpc,
  WsEsveoNotionDisconnectRpc,
  WsEsveoNotionPageRpc,
  WsEsveoNotionPageRefsRpc,
  WsEsveoNotionFileUrlRpc,
  // Suggested quick replies beside Cite.
  WsCitationRepliesSuggestRpc,
);
