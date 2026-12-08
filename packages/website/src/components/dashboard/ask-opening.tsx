import { PageHeading } from "./ui/page-heading";

export function AskTranscriptOpening({ label }: { label: string }) {
  return (
    <div className="ask-transcript-opening">
      <p role="status">{label}</p>
      <div className="ask-opening-lines" aria-hidden="true">
        <i className="workspace-bone" />
        <i className="workspace-bone" />
        <i className="workspace-bone" />
      </div>
    </div>
  );
}

export function AskRouteOpening() {
  return (
    <>
      <PageHeading
        title="Ask Grove"
        actions={
          <div className="ask-page-actions" aria-hidden="true">
            <i className="workspace-bone app-button ask-heading-bone" />
            <i className="workspace-bone app-button ask-heading-bone" />
          </div>
        }
      />
      <div className="ask-console ask-route-opening" data-empty-chat>
        <div className="ask-toolbar" aria-hidden="true">
          <i className="workspace-bone" />
          <i className="workspace-bone" />
        </div>
        <div className="ask-conversation">
          <AskTranscriptOpening label="Opening Ask Grove…" />
        </div>
        <div className="ask-compose-area" aria-hidden="true">
          <div className="ask-composer">
            <div className="ask-draft-surface">
              <i className="workspace-bone" />
              <div className="ask-composer-footer">
                <i className="workspace-bone" />
                <div className="ask-response-options">
                  <i className="workspace-bone" />
                  <i className="workspace-bone" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
