// Az SCKK API kliense. A bot nem nyúl közvetlenül az adatbázishoz.
function createApi({ url, key, fetchImpl = fetch }) {
  async function call(action, body = {}) {
    const res = await fetchImpl(`${url}?action=${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(`API ${action}: ${data?.error ?? `HTTP ${res.status}`}`);
    }
    return data;
  }

  return {
    sync: (payload) => call('bot_sync', payload),
    nextClosing: async () => (await call('bot_closing_next')).post,
    closingDone: (id, messageId) => call('bot_closing_done', { id, message_id: messageId }),
    closingFailed: (id, error) => call('bot_closing_done', { id, error }),
    nextWarning: async () => (await call('bot_warning_next')).warning,
    warningDone: (id, messageId) => call('bot_warning_done', { id, message_id: messageId }),
    warningFailed: (id, error) => call('bot_warning_done', { id, error }),
  };
}

module.exports = { createApi };
