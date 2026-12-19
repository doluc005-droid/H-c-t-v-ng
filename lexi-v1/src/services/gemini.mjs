function retryAfterFrom(response) {
  const value=response?.headers?.get?.('Retry-After')?.trim();
  if(!value)return 0;
  const seconds=Number(value);
  const milliseconds=Number.isFinite(seconds)?seconds*1000:Date.parse(value)-Date.now();
  return Number.isFinite(milliseconds)&&milliseconds>0?milliseconds:0;
}

function requestCode(status) {
  if(status===401)return 'AUTH_SESSION';
  if(status===403)return 'AI_ACCESS';
  if(status===429)return 'RATE_UNKNOWN';
  if(status===546)return 'EDGE_LIMIT';
  if(status===408||status===504)return 'UPSTREAM_TIMEOUT';
  if(status===502||status===503)return 'PROVIDER_BUSY';
  return 'AI_HTTP_ERROR';
}

export async function callGemini({db, config, user, fetcher = fetch}, body, {signal, timeoutMs} = {}) {
  if (!user) throw Object.assign(new Error('Cần cấu hình Supabase và đăng nhập để dùng Gemini.'), {
    code:'AUTH_SESSION',retryable:false
  });

  const controller = new AbortController();
  let timedOut = false;
  let rejectAborted;
  const aborted = new Promise((_, reject) => { rejectAborted = reject; });
  const abortError = () => Object.assign(
    new Error(timedOut ? 'Gemini phản hồi quá lâu. Hãy thử lại.' : 'Yêu cầu đã bị hủy.'),
    {
      name: timedOut ? 'TimeoutError' : 'AbortError',
      code: timedOut ? 'UPSTREAM_TIMEOUT' : 'REQUEST_ABORTED',
      retryable: timedOut
    }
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
      if (error || !session) throw Object.assign(new Error('Phiên đăng nhập đã hết hạn.'), {
        code:'AUTH_SESSION',retryable:false
      });
      if (session.user?.id !== user.id) {
        throw Object.assign(new Error('Tài khoản đăng nhập đã thay đổi. Tải lại dữ liệu rồi thử lại.'), {
          code:'AUTH_SESSION',retryable:false
        });
      }

      let response;
      try{
        response = await fetcher(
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
      }catch(cause){
        if(controller.signal.aborted)throw abortError();
        throw Object.assign(new Error('Không kết nối được với Gemini. Hãy thử lại sau.'), {
          name:'NetworkError',code:'PROVIDER_BUSY',retryable:true,cause
        });
      }
      if (controller.signal.aborted) throw abortError();

      let output;
      try {
        output = await response.json();
      } catch {
        if (response.ok) throw new Error('AI trả dữ liệu không hợp lệ.');
      }
      if (!response.ok) {
        const legacyCode=requestCode(response.status);
        const code=typeof output?.code==='string'?output.code:legacyCode;
        let retryable=typeof output?.retryable==='boolean'?output.retryable:
          ['RATE_UNKNOWN','EDGE_LIMIT','UPSTREAM_TIMEOUT'].includes(code)||response.status===502;
        let retryAfterMs=Number(output?.retryAfterMs)||retryAfterFrom(response);
        if(code==='RATE_UNKNOWN'){
          retryable=true;
          retryAfterMs=Math.max(retryAfterMs,60000);
        }
        if(code==='EDGE_LIMIT'){
          retryable=true;
          retryAfterMs=Math.max(retryAfterMs,60000);
        }
        if(code==='AUTH_SESSION'||code==='AI_ACCESS')retryable=false;
        let message=typeof output?.error==='string'?output.error:`Gemini API lỗi ${response.status}`;
        if(response.status===503&&typeof output?.code!=='string')message='Dịch vụ tạm gián đoạn.';
        const requestError = Object.assign(new Error(message),{
          status: response.status,
          code,
          retryable,
          ...(retryAfterMs>0?{retryAfterMs}:{})
        });
        throw requestError;
      }
      return output;
    })(), aborted]);
  } finally {
    if (timer !== null) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
