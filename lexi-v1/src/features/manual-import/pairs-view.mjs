import {createCard, normalizeWord} from '../../domain/cards.mjs';
import {parsePairs} from './pairs.mjs?v=1.6.0';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const rowKey = (lang, row) => `${lang}:${normalizeWord(row.word)}`;

export function mountPairs(root, {getKnownWords, savePairs, close}) {
  let text = '';
  let lang = 'en';
  let fieldSeparator = 'auto';
  let recordSeparator = 'newline';
  let selected = new Set();
  let priorReady = new Set();
  let cardsByKey = new Map();
  let confirmedSaved = new Map();
  let pending = null;
  let busy = false;
  let error = '';
  let status = '';
  let savedSearch = '';
  let disposed = false;
  let saveToken = 0;

  function knownWordsFor(language) {
    const knownWords = getKnownWords(language) || [];
    const confirmedWords = [...confirmedSaved.values()]
      .filter(card => card.lang === language)
      .map(card => card.word);
    return [...knownWords, ...confirmedWords];
  }

  function parsed() {
    const result = parsePairs(text, {
      lang,
      fieldSeparator,
      recordSeparator,
      knownWords: knownWordsFor(lang)
    });
    const ready = new Set(result.rows
      .filter(row => row.status === 'ready')
      .map(row => rowKey(lang, row)));
    for (const key of ready) {
      if (!priorReady.has(key)) selected.add(key);
    }
    priorReady = ready;
    return result;
  }

  function chosenRows(rows) {
    return rows.filter(row => row.status === 'ready' && selected.has(rowKey(lang, row)));
  }

  function draw(restoreText = false) {
    if (disposed) return;
    const active = restoreText && document.activeElement?.id === 'pairs-text';
    const start = active ? document.activeElement.selectionStart : null;
    const end = active ? document.activeElement.selectionEnd : null;
    const result = parsed();
    const rows = result.rows;
    const readyCount = rows.filter(row => row.status === 'ready').length;
    const checkedCount = chosenRows(rows).length;
    const counts = [
      `${readyCount} từ hợp lệ`,
      `${rows.filter(row => row.status === 'duplicateKnown' || row.status === 'duplicateInput').length} trùng`,
      `${rows.filter(row => row.status === 'invalid').length} cần sửa`
    ].join(' · ');

    root.innerHTML = `<div class="between"><h1>Dán danh sách từ – nghĩa</h1><button id="pairs-close" class="icon" aria-label="Quay lại">×</button></div>
      <section class="card pairs-card">
        <p class="muted">Mỗi dòng một cặp. Ví dụ <b>ubiquitous, có mặt ở khắp nơi</b> hoặc <b>well-being - sức khỏe</b>. Không cần Gemini.</p>
        <label for="pairs-lang">Ngôn ngữ</label>
        <select id="pairs-lang"><option value="en" ${lang === 'en' ? 'selected' : ''}>English</option><option value="zh" ${lang === 'zh' ? 'selected' : ''}>中文</option></select>
        <label for="pairs-separator">Dấu phân cách từ và nghĩa</label>
        <select id="pairs-separator">
          <option value="auto" ${fieldSeparator === 'auto' ? 'selected' : ''}>Tự nhận diện</option>
          <option value="tab" ${fieldSeparator === 'tab' ? 'selected' : ''}>Tab</option>
          <option value="comma" ${fieldSeparator === 'comma' ? 'selected' : ''}>Dấu phẩy</option>
          <option value="dash" ${fieldSeparator === 'dash' ? 'selected' : ''}>Gạch ngang có khoảng trắng</option>
        </select>
        <label for="pairs-records">Cách tách thẻ</label>
        <select id="pairs-records"><option value="newline" ${recordSeparator === 'newline' ? 'selected' : ''}>Mỗi dòng một thẻ</option><option value="newlineOrSemicolon" ${recordSeparator === 'newlineOrSemicolon' ? 'selected' : ''}>Xuống dòng hoặc dấu chấm phẩy</option></select>
        <label for="pairs-text">Dán danh sách (tối đa 200 cặp, 48.000 ký tự)</label>
        <textarea id="pairs-text" rows="9" maxlength="48001" placeholder="ubiquitous, có mặt ở khắp nơi\nwell-being - sức khỏe, sự an lành\nlook forward to\t mong đợi">${escape(text)}</textarea>
        ${result.error ? `<p class="notice" role="alert">${escape(result.error)}</p>` : `<p class="pairs-count" role="status">${counts}</p>`}
        <div class="bulk-actions"><button id="pairs-all" ${busy || !readyCount ? 'disabled' : ''}>Chọn tất cả hợp lệ</button><button id="pairs-none" ${busy || !checkedCount ? 'disabled' : ''}>Bỏ chọn</button></div>
        <div class="pairs-preview" aria-label="Xem trước danh sách">${rows.map((row, index) => {
          const key = rowKey(lang, row);
          const ready = row.status === 'ready';
          const label = ready ? 'Sẵn sàng' : row.status === 'invalid' ? 'Cần sửa' : 'Đã trùng';
          const location = `Dòng ${row.line}${row.part > 1 ? `, mục ${row.part}` : ''}`;
          return `<div class="pairs-row ${ready ? '' : 'pairs-row-muted'}" data-pair-row>
            ${ready ? `<input type="checkbox" data-pair-check="${index}" aria-label="Chọn ${escape(row.word)}" ${selected.has(key) ? 'checked' : ''} ${busy ? 'disabled' : ''}>` : '<span class="pairs-check-placeholder" aria-hidden="true"></span>'}
            <div><div class="between"><b>${escape(row.word || '(thiếu từ)')}</b><small>${escape(location)} · ${label}</small></div>
            ${row.meaning ? `<p>${escape(row.meaning)}</p>` : ''}${row.reason ? `<small class="import-error">${escape(row.reason)}</small>` : ''}</div>
          </div>`;
        }).join('') || '<p class="muted">Chưa có cặp từ nào để xem trước.</p>'}</div>
        ${pending ? `<button class="primary bulk-wide" id="pairs-retry" ${busy ? 'disabled' : ''}>${busy ? 'Đang thử lưu…' : `Thử lưu lại ${pending.cards.length} từ`}</button>` : `<button class="primary bulk-wide" id="pairs-save" ${busy || result.error || !checkedCount ? 'disabled' : ''}>${busy ? 'Đang lưu…' : `Lưu ${checkedCount} từ`}</button>`}
        <p class="pairs-status" role="status" aria-live="polite">${escape(status)}</p>
        ${savedSearch ? `<button id="pairs-find-saved" class="bulk-wide">Tìm “${escape(savedSearch)}” trong từ điển</button>` : ''}
        ${error ? `<p class="notice" role="alert">${escape(error)}</p>` : ''}
        <small>IPA, từ loại, định nghĩa, câu ví dụ và cấp độ có thể bổ sung sau. Thẻ sẽ có nghĩa ngay để học và được đồng bộ theo tài khoản.</small>
      </section>`;

    const leave = (search = savedSearch) => {
      if (busy) return;
      const current = parsePairs(text, {
        lang,
        fieldSeparator,
        recordSeparator,
        knownWords: knownWordsFor(lang)
      });
      const hasUnfinishedRows = current.error
        ? Boolean(text.trim())
        : current.rows.some(row => row.status === 'invalid' ||
            (row.status === 'ready' && selected.has(rowKey(lang, row))));
      if ((pending || hasUnfinishedRows) && !confirm('Bạn còn từ chưa lưu hoặc dòng cần sửa. Rời màn hình và bỏ phần này?')) return;
      dispose();
      close(search);
    };
    root.querySelector('#pairs-close').onclick = () => leave();
    root.querySelector('#pairs-find-saved')?.addEventListener('click', () => leave(savedSearch));
    root.querySelector('#pairs-text').oninput = event => {
      text = event.target.value;
      error = '';
      status = '';
      savedSearch = '';
      draw(true);
    };
    root.querySelector('#pairs-lang').onchange = event => {
      lang = event.target.value;
      priorReady.clear();
      savedSearch = '';
      draw();
    };
    root.querySelector('#pairs-separator').onchange = event => {
      fieldSeparator = event.target.value;
      priorReady.clear();
      savedSearch = '';
      draw();
    };
    root.querySelector('#pairs-records').onchange = event => {
      recordSeparator = event.target.value;
      priorReady.clear();
      savedSearch = '';
      draw();
    };
    root.querySelectorAll('[data-pair-check]').forEach(input => {
      input.onchange = () => {
        const row = rows[Number(input.dataset.pairCheck)];
        const key = rowKey(lang, row);
        if (input.checked) selected.add(key);
        else selected.delete(key);
        draw();
      };
    });
    root.querySelector('#pairs-all').onclick = () => {
      for (const row of rows) if (row.status === 'ready') selected.add(rowKey(lang, row));
      draw();
    };
    root.querySelector('#pairs-none').onclick = () => {
      for (const row of rows) selected.delete(rowKey(lang, row));
      draw();
    };
    root.querySelector('#pairs-save')?.addEventListener('click', () => void save(chosenRows(rows)));
    root.querySelector('#pairs-retry')?.addEventListener('click', () => void save(pending.cards, true));

    if (active) {
      const input = root.querySelector('#pairs-text');
      input.focus();
      input.setSelectionRange(start, end);
      input.scrollTop = Math.max(0, input.scrollHeight - input.clientHeight);
    }
  }

  function prepareCard(row) {
    const key = rowKey(lang, row);
    const existing = cardsByKey.get(key);
    if (existing) {
      if (existing.meaning !== row.meaning) {
        cardsByKey.set(key, {...existing, meaning: row.meaning});
      }
      return cardsByKey.get(key);
    }
    const card = createCard({
      word: row.word,
      meaning: row.meaning,
      lang,
      ipa: '',
      pos: '',
      definition: '',
      example: '',
      translation: '',
      level: ''
    });
    cardsByKey.set(key, card);
    return card;
  }

  async function save(rows, retry = false) {
    if (busy || disposed) return;
    const batch = retry ? pending?.cards : rows.map(prepareCard);
    if (!batch?.length) return;
    if (!retry) pending = {cards: batch};
    busy = true;
    error = '';
    status = 'Đang lưu danh sách vào từ điển…';
    const token = ++saveToken;
    draw();
    try {
      const result = await savePairs(batch);
      if (disposed || token !== saveToken) return;
      pending = null;
      for (const card of batch) confirmedSaved.set(rowKey(card.lang, card), card);
      savedSearch = batch[0]?.word || '';
      if (result.refreshNeeded) {
        status = 'Đã lưu, hãy làm mới kho từ.';
      } else {
        status = `Đã lưu ${result.added} từ; bỏ qua ${result.duplicates} từ trùng.`;
      }
    } catch (cause) {
      if (disposed || token !== saveToken) return;
      error = cause?.message || String(cause);
      status = 'Chưa xác nhận lưu xong. Danh sách và mã thẻ được giữ để thử lại an toàn.';
    } finally {
      if (!disposed && token === saveToken) {
        busy = false;
        draw();
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    saveToken++;
    root.replaceChildren();
    selected.clear();
    cardsByKey.clear();
    confirmedSaved.clear();
    pending = null;
  }

  draw();
  return {dispose};
}
