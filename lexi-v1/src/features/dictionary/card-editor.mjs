const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const fields = [
  ['ipa', 'IPA / Pinyin', 'input'],
  ['pos', 'Từ loại', 'input'],
  ['meaning', 'Nghĩa tiếng Việt', 'textarea'],
  ['definition', 'Định nghĩa', 'textarea'],
  ['example', 'Câu ví dụ', 'textarea'],
  ['translation', 'Dịch ví dụ', 'textarea'],
  ['level', 'Cấp độ', 'input']
];

function changed(a, b) {
  return ['word', 'lang', ...fields.map(([key]) => key)]
    .some(key => String(a[key] ?? '') !== String(b[key] ?? ''));
}

export function mountCardEditor(root, card, {saveCard, close}) {
  let saved = {...card};
  let draft = {...card};
  let busy = false;
  let status = '';
  let error = '';
  let disposed = false;

  function readForm() {
    const form = root.querySelector('#card-editor-form');
    if (!form) return draft;
    const values = Object.fromEntries(new FormData(form));
    for (const key of Object.keys(values)) values[key] = String(values[key]).trim();
    return {...draft, ...values};
  }

  function fieldMarkup([key, label, type]) {
    const value = escape(draft[key]);
    const required = key === 'meaning' ? 'required' : '';
    if (type === 'textarea') {
      return `<label for="card-${key}">${label}${required ? ' *' : ''}</label><textarea id="card-${key}" name="${key}" rows="${key === 'example' || key === 'translation' ? 3 : 2}" maxlength="500" ${required}>${value}</textarea>`;
    }
    const maxLength = key === 'ipa' || key === 'level' ? 120 : 200;
    return `<label for="card-${key}">${label}</label><input id="card-${key}" name="${key}" maxlength="${maxLength}" value="${value}">`;
  }

  function draw() {
    if (disposed) return;
    root.innerHTML = `<div class="between"><h1>Chỉnh sửa từ</h1><button id="card-editor-close" class="icon" aria-label="Quay lại">×</button></div>
      <section class="card card-editor">
        <p class="muted">Chỉnh sửa thông tin của <b>${escape(draft.word)}</b>. Câu ví dụ và các mục khác có thể để trống.</p>
        <form id="card-editor-form">
          <label for="card-lang">Ngôn ngữ</label>
          <select id="card-lang" name="lang"><option value="en" ${draft.lang === 'en' ? 'selected' : ''}>English</option><option value="zh" ${draft.lang === 'zh' ? 'selected' : ''}>中文</option></select>
          <label for="card-word">Từ *</label><input id="card-word" name="word" maxlength="120" value="${escape(draft.word)}" required>
          ${fields.map(fieldMarkup).join('')}
          <p class="muted">Khi lưu, Lexi giữ nguyên ID và lịch sử ôn của từ.</p>
          <button class="primary" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
        </form>
        <p role="status" aria-live="polite">${escape(status)}</p>
        ${error ? `<p class="notice" role="alert">${escape(error)}</p>` : ''}
      </section>
      <button id="card-editor-back" ${busy ? 'disabled' : ''}>Quay lại từ điển</button>`;

    root.querySelector('#card-editor-form').addEventListener('input', () => {
      status = '';
      error = '';
      const message = root.querySelector('[role="status"]');
      const alert = root.querySelector('[role="alert"]');
      if (message) message.textContent = '';
      alert?.remove();
    });
    root.querySelector('#card-editor-form').addEventListener('submit', event => {
      event.preventDefault();
      void submit();
    });
    root.querySelector('#card-editor-close').onclick = leave;
    root.querySelector('#card-editor-back').onclick = leave;
  }

  async function submit() {
    if (busy || disposed) return;
    const next = readForm();
    if (!next.word?.trim() || !next.meaning?.trim()) {
      error = 'Cần có từ và nghĩa tiếng Việt.';
      draw();
      return;
    }
    draft = next;
    busy = true;
    status = 'Đang lưu thay đổi vào từ điển…';
    error = '';
    draw();
    try {
      await saveCard({...draft});
      if (disposed) return;
      saved = {...draft};
      status = `Đã lưu thay đổi cho “${saved.word}”.`;
    } catch (cause) {
      if (disposed) return;
      error = cause?.message || String(cause);
      status = 'Chưa lưu được. Thông tin đang nhập vẫn được giữ để thử lại.';
    } finally {
      if (!disposed) {
        busy = false;
        draw();
      }
    }
  }

  function leave() {
    if (busy || disposed) return;
    const current = readForm();
    if (changed(saved, current) && !confirm('Bạn còn thay đổi chưa lưu. Rời màn hình và bỏ thay đổi?')) return;
    dispose();
    close(saved.word);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    root.replaceChildren();
  }

  draw();
  return {dispose};
}
