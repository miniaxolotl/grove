/** Semantic panel state; status/notice wording is presentation only. */
export enum PanelSearchPhase {
  Idle = "idle",
  Waiting = "waiting",
  Searching = "searching",
  Ready = "ready",
  Paused = "paused",
  Failed = "failed",
}

export enum PanelNoticeKind {
  Message = "message",
  SignIn = "sign_in",
}

export const resumePanelSearch = (phase: PanelSearchPhase) =>
  phase === PanelSearchPhase.Paused;

export const panelNoticeVisible = (
  kind: PanelNoticeKind,
  writing: boolean,
  signedIn: boolean,
) => !(kind === PanelNoticeKind.SignIn && writing && !signedIn);
