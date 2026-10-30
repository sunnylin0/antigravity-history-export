import axios from 'axios';
import https from 'https';

const BASE_PATH = "exa.language_server_pb.LanguageServerService";

// Antigravity calls use self-signed certificates for local communication
const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

export type EndpointProtocol = "https" | "http";

/**
 * Call LanguageServer / Hub Daemon gRPC-Web API over JSON.
 */
export async function callApi(
  port: number,
  csrfToken: string,
  method: string,
  params: any = {},
  timeout: number = 15000,
  protocol: EndpointProtocol = "https"
): Promise<any> {
  const url = `${protocol}://127.0.0.1:${port}/${BASE_PATH}/${method}`;
  try {
    const response = await axios.post(url, params, {
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "X-Codeium-Csrf-Token": csrfToken,
      },
      httpsAgent: protocol === "https" ? httpsAgent : undefined,
      timeout,
    });
    if (response.status === 200) {
      return response.data;
    }
  } catch (error) {
    // Ignore connection or timeout errors as they are expected during probing
    return null;
  }
  return null;
}

/**
 * Fetch all conversation summaries from the API.
 */
export async function getAllTrajectories(
  port: number,
  csrf: string,
  protocol: EndpointProtocol = "https"
): Promise<any> {
  const result = await callApi(port, csrf, "GetAllCascadeTrajectories", {}, 3000, protocol);
  return result?.trajectorySummaries || {};
}

/**
 * Search conversations via Hub Daemon gRPC-Web API.
 */
export async function searchConversations(
  port: number,
  csrf: string,
  protocol: EndpointProtocol = "https"
): Promise<any[]> {
  const result = await callApi(port, csrf, "SearchConversations", {}, 5000, protocol);
  return result?.results || [];
}

/**
 * Fetch metadata for a specific conversation ID.
 */
export async function getConversationMetadata(
  port: number,
  csrf: string,
  conversationId: string,
  protocol: EndpointProtocol = "https"
): Promise<any> {
  return await callApi(
    port,
    csrf,
    "GetConversationMetadata",
    { conversationId },
    5000,
    protocol
  );
}

/**
 * Fetch all steps (messages) for a specific conversation.
 */
export async function getTrajectorySteps(
  port: number,
  csrf: string,
  cascadeId: string,
  stepCount: number = 1000,
  protocol: EndpointProtocol = "https"
): Promise<any[]> {
  const result = await callApi(
    port,
    csrf,
    "GetCascadeTrajectorySteps",
    { cascadeId, startIndex: 0, endIndex: Math.max(stepCount + 50, 1000) },
    30000,
    protocol
  );
  return result?.steps || result?.messages || [];
}
