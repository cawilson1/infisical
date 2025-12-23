/**
 * PAM Web Access Page
 * Browser-based SQL interface for Postgres databases through the PAM infrastructure.
 * Accessed via: /organizations/:orgId/projects/pam/:projectId/web-access
 */
import { useState } from "react";
import { faCopy } from "@fortawesome/free-regular-svg-icons";
import { faPlay, faStop } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSearch } from "@tanstack/react-router";

import { createNotification } from "@app/components/notifications";
import { Button, IconButton, TextArea } from "@app/components/v2";
import {
  useExecutePamWebAccessQuery,
  useStartPamWebAccess,
  useStopPamWebAccess
} from "@app/hooks/api/pam";

export const PamWebAccessPage = () => {
  const search = useSearch({
    from: "/_authenticate/_inject-org-details/_org-layout/organizations/$orgId/projects/pam/$projectId/_pam-layout/web-access"
  });

  const { accountPath, projectId } = search;

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<{ username?: string; database?: string } | null>(
    null
  );
  const [sql, setSql] = useState("SELECT current_user, current_database()");
  const [result, setResult] = useState<string>("");

  const startSession = useStartPamWebAccess();
  const executeQuery = useExecutePamWebAccessQuery();
  const stopSession = useStopPamWebAccess();

  const isSessionActive = !!sessionId;
  const isLoading = startSession.isPending || executeQuery.isPending || stopSession.isPending;

  const handleStartSession = async () => {
    try {
      const response = await startSession.mutateAsync({
        accountPath,
        projectId
      });

      setSessionId(response.sessionId);
      setSessionInfo({ username: response.username, database: response.database });
      setResult(JSON.stringify({ message: response.message, sessionId: response.sessionId }, null, 2));

      createNotification({
        text: "Session started successfully",
        type: "success"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to start session";
      setResult(JSON.stringify({ error: message }, null, 2));
      createNotification({
        text: message,
        type: "error"
      });
    }
  };

  const handleRunQuery = async () => {
    if (!sessionId) return;

    try {
      const response = await executeQuery.mutateAsync({
        sessionId,
        sql
      });

      setResult(JSON.stringify(response, null, 2));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Query failed";
      setResult(JSON.stringify({ error: message }, null, 2));
      createNotification({
        text: message,
        type: "error"
      });
    }
  };

  const handleStopSession = async () => {
    if (!sessionId) return;

    try {
      await stopSession.mutateAsync({ sessionId });

      setSessionId(null);
      setSessionInfo(null);
      setResult(JSON.stringify({ message: "Session stopped successfully" }, null, 2));

      createNotification({
        text: "Session stopped",
        type: "success"
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to stop session";
      setResult(JSON.stringify({ error: message }, null, 2));
      createNotification({
        text: message,
        type: "error"
      });
    }
  };

  return (
    <div className="container mx-auto flex max-w-4xl flex-col gap-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-mineshaft-100">PAM Web Access</h1>
          <p className="text-sm text-mineshaft-400">
            Account: <span className="text-mineshaft-200">{accountPath}</span>
          </p>
          {sessionInfo && (
            <p className="text-sm text-mineshaft-400">
              Connected as: <span className="text-mineshaft-200">{sessionInfo.username}</span> to{" "}
              <span className="text-mineshaft-200">{sessionInfo.database}</span>
            </p>
          )}
        </div>
        <div className="flex gap-2">
          {!isSessionActive ? (
            <Button
              onClick={handleStartSession}
              isLoading={startSession.isPending}
              leftIcon={<FontAwesomeIcon icon={faPlay} />}
              colorSchema="primary"
            >
              Start Session
            </Button>
          ) : (
            <Button
              onClick={handleStopSession}
              isLoading={stopSession.isPending}
              leftIcon={<FontAwesomeIcon icon={faStop} />}
              colorSchema="danger"
            >
              Stop Session
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-mineshaft-600 bg-mineshaft-800 p-4">
        <div>
          <label className="mb-2 block text-sm font-medium text-mineshaft-300">SQL Query</label>
          <TextArea
            value={sql}
            onChange={(e) => setSql(e.target.value)}
            placeholder="Enter SQL query..."
            className="min-h-[120px] font-mono text-sm"
            disabled={!isSessionActive}
          />
        </div>

        <Button
          onClick={handleRunQuery}
          isLoading={executeQuery.isPending}
          disabled={!isSessionActive || !sql.trim()}
          leftIcon={<FontAwesomeIcon icon={faPlay} />}
          colorSchema="secondary"
        >
          Run SQL
        </Button>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-mineshaft-600 bg-mineshaft-800 p-4">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium text-mineshaft-300">Result (JSON)</label>
          <IconButton
            ariaLabel="copy"
            variant="outline_bg"
            colorSchema="secondary"
            size="xs"
            isDisabled={!result}
            onClick={() => {
              navigator.clipboard.writeText(result);
              createNotification({
                text: "Copied to clipboard",
                type: "info"
              });
            }}
          >
            <FontAwesomeIcon icon={faCopy} />
          </IconButton>
        </div>
        <pre className="max-h-[400px] min-h-[200px] overflow-auto rounded bg-mineshaft-900 p-4 font-mono text-sm text-mineshaft-200">
          {result || "No results yet. Start a session and run a query."}
        </pre>
      </div>
    </div>
  );
};
