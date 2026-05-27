import axios from 'axios';
import https from 'https';

const BASE_PATH = "exa.language_server_pb.LanguageServerService";

// Antigravity calls use self-signed certificates for local communication
const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

/**
 * Call LanguageServer gRPC-Web API over JSON.
 */
export async function callApi(
  port: number,
  csrfToken: string,
  method: string,
  params: any = {},
  timeout: number = 15000
): Promise<any> {
  const url = `https://localhost:${port}/${BASE_PATH}/${method}`;
  try {
    const response = await axios.post(url, params, {
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "X-Codeium-Csrf-Token": csrfToken,
      },
      httpsAgent,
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
export async function getAllTrajectories(port: number, csrf: string): Promise<any> {
  const result = await callApi(port, csrf, "GetAllCascadeTrajectories", {}, 3000);
  return result?.trajectorySummaries || {};
}

/**
 * Fetch all steps (messages) for a specific conversation.
 */
export async function getTrajectorySteps(
  port: number,
  csrf: string,
  cascadeId: string,
  stepCount: number = 1000
): Promise<any[]> {
  const result = await callApi(
    port,
    csrf,
    "GetCascadeTrajectorySteps",
    { cascadeId, startIndex: 0, endIndex: stepCount + 10 },
    30000
  );
  return result?.steps || result?.messages || [];
}
