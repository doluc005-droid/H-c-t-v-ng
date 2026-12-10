export async function callGemini({db, config, user, fetcher = fetch}, body) {
  if (!user) throw new Error('Cần cấu hình Supabase và đăng nhập để dùng Gemini.');
  const {data: {session}, error} = await db.auth.getSession();
  if (error || !session) throw new Error('Phiên đăng nhập đã hết hạn.');

  const response = await fetcher(
    `${config.supabaseUrl.replace(/\/$/, '')}/functions/v1/gemini`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
        apikey: config.supabaseKey
      },
      body: JSON.stringify(body)
    }
  );
  const output = await response.json();
  if (!response.ok) throw new Error(output.error || `Gemini API lỗi ${response.status}`);
  return output;
}
