/**
 * One call to an OpenAI-compatible `/chat/completions` (AI_BASE_URL): messages in, the reply's
 * text out. Shared by the adult classifier and the issue namer; over an injected `fetch`, so pure.
 * Failures are AiError with a message short enough for an `ai_error` column.
 */

export interface AiConfig {
	/** OpenAI-style base URL ending in /v1. */
	baseUrl: string;
	apiKey: string | null;
	model: string;
}

export interface ChatOptions {
	fetch?: typeof fetch;
	timeoutMs?: number;
}

export type ChatMessage = { role: string; content: string };

/** Why a call failed, short enough for an `ai_error` column. */
export class AiError extends Error {}

export function createChat(
	config: AiConfig,
	{ fetch: doFetch = fetch, timeoutMs = 60_000 }: ChatOptions = {}
) {
	return async (messages: ChatMessage[]): Promise<string> => {
		let response: Response;
		try {
			response = await doFetch(`${config.baseUrl}/chat/completions`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {})
				},
				body: JSON.stringify({ model: config.model, messages, temperature: 0, stream: false }),
				signal: AbortSignal.timeout(timeoutMs)
			});
		} catch (err) {
			const name = (err as Error)?.name;
			throw new AiError(
				name === 'TimeoutError' || name === 'AbortError'
					? `no answer in ${Math.round(timeoutMs / 1000)} s`
					: `request failed: ${(err as Error)?.message ?? err}`
			);
		}
		if (!response.ok) {
			let code = '';
			try {
				const body = (await response.json()) as { error?: { code?: unknown } };
				if (typeof body?.error?.code === 'string') code = ` ${body.error.code.slice(0, 60)}`;
			} catch {
				// not JSON
			}
			throw new AiError(`HTTP ${response.status}${code}`);
		}
		let content: unknown;
		try {
			const body = (await response.json()) as {
				choices?: { message?: { content?: unknown } }[];
			};
			content = body?.choices?.[0]?.message?.content;
		} catch {
			throw new AiError('the answer is not JSON');
		}
		if (typeof content !== 'string') throw new AiError('the answer has no message');
		return content;
	};
}
