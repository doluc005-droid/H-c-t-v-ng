import {MAX_TEXT} from './candidates.mjs';

let mammothPromise;
let pdfPromise;

function loadMammoth() {
  if (globalThis.mammoth) return Promise.resolve(globalThis.mammoth);
  return mammothPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.9.0/mammoth.browser.min.js';
    script.onload = () => globalThis.mammoth
      ? resolve(globalThis.mammoth)
      : reject(Error('Không tải được bộ đọc Word.'));
    script.onerror = () => {
      mammothPromise = null;
      script.remove();
      reject(Error('Không tải được bộ đọc Word; kiểm tra Internet.'));
    };
    document.head.append(script);
  });
}

async function loadPdfJs() {
  if (!pdfPromise) {
    pdfPromise = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@6.3.289/legacy/build/pdf.mjs')
      .then(module => {
        module.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.3.289/legacy/build/pdf.worker.mjs';
        return module;
      })
      .catch(error => {
        pdfPromise = null;
        throw Error('Không tải được bộ đọc PDF: ' + error.message);
      });
  }
  return pdfPromise;
}

export async function extractPdfPages(document, onSkippedPages = () => {}) {
  const pages = [];
  let emptyPages = 0;
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    let content;
    try {
      content = await page.getTextContent();
    } finally {
      page.cleanup();
    }
    const pageText = content.items.map(item => item.str === undefined ? '' : item.str + (item.hasEOL ? '\n' : ' ')).join('');
    if (pageText.trim()) pages.push(pageText);
    else emptyPages++;
  }
  if (!pages.length) throw Error(`PDF có ${emptyPages} trang không đọc được chữ (có thể là ảnh scan); hãy OCR hoặc dán nội dung trước.`);
  if (emptyPages) onSkippedPages(emptyPages);
  return pages.join('\n\n');
}

export async function readDocument(file, onSkippedPages = () => {}) {
  if (file.size > 15 * 1024 * 1024) throw Error('Tệp vượt 15 MB: ' + file.name);
  const extension = file.name.split('.').pop().toLowerCase();
  let text = '';
  if (extension === 'txt') text = await file.text();
  else if (extension === 'docx') {
    const mammoth = await loadMammoth();
    text = (await mammoth.extractRawText({arrayBuffer: await file.arrayBuffer()})).value;
  } else if (extension === 'pdf') {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false});
    try {
      const document = await task.promise;
      if (document.numPages > 100) throw Error('PDF quá 100 trang; hãy chia nhỏ.');
      text = await extractPdfPages(document, onSkippedPages);
    } finally {
      await task.destroy();
    }
  } else throw Error('Chỉ hỗ trợ PDF có chữ, DOCX và TXT. File .doc cần lưu lại thành .docx.');

  if (!text.trim()) throw Error('Không tìm thấy văn bản trong ' + file.name);
  if (text.length > MAX_TEXT) throw Error('Văn bản quá dài; hãy chia nhỏ tài liệu.');
  return text.trim();
}
