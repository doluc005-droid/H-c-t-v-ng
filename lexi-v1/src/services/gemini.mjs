export async function callGemini({db, config, user, fetcher = fetch}, body, {signal, timeoutMs} = {}) {
  if (!user) throw new Error('Cần cấu hình Supabase và đăng nhập để dùng Gemini.');

  const controller = new AbortController();
  let timedOut = false;
  let rejectAborted;
  const aborted = new Promise((_, reject) => { rejectAborted = reject; });
  const abortError = () => Object.assign(
    new Error(timedOut ? 'Gemini phản hồi quá lâu. Hãy thử lại.' : 'Yêu cầu đã bị hủy.'),
    {name: timedOut ? 'TimeoutError' : 'AbortError'}
  );
  const onAbort = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    rejectAborted(abortError());
  };

  signal?.addEventListener('abort', onAbort, {once: true});
  const timer = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? setTimeout(() => { timedOut = true; onAbort(); }, timeoutMs)
    : null;
  if (signal?.aborted) onAbort();

  try {
    return await Promise.race([(async () => {
      if (controller.signal.aborted) throw abortError();
      const {data: {session}, error} = await db.auth.getSession();
      if (controller.signal.aborted) throw abortError();
      if (error || !session) throw new Error('Phiên đăng nhập đã hết hạn.');
      if (session.user?.id !== user.id) {
        throw new Error('Tài khoản đăng nhập đã thay đổi. Tải lại dữ liệu rồi thử lại.');
      }

      const response = await fetcher(
        `${config.supabaseUrl.replace(/\/$/, '')}/functions/v1/gemini`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
            apikey: config.supabaseKey
          },
          body: JSON.stringify(body),
          signal: controller.signal
        }
      );
      if (controller.signal.aborted) throw abortError();

      let output;
      try {
        output = await response.json();
      } catch {
        if (response.ok) throw new Error('AI trả dữ liệu không hợp lệ.');
      }
      if (!response.ok) {
        const requestError = new Error(output?.error || `Gemini API lỗi ${response.status}`);
        requestError.status = response.status;
        throw requestError;
      }
      return output;
    })(), aborted]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
