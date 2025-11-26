const STORAGE_KEY = 'overrides';
const TYPE_REDIRECT = 'redirect';
const TYPE_PATCH = 'patch';
const overridesContainer = document.querySelector('#overrides');
const statusEl = document.querySelector('#status');
const addBtn = document.querySelector('#addOverride');
const saveBtn = document.querySelector('#saveOverrides');
const template = document.querySelector('#override-template');
const FILE_ACCEPT = '.js,text/javascript,text/plain';

addBtn.addEventListener('click', () => {
  addOverrideCard();
});

saveBtn.addEventListener('click', async () => {
  setBusy(true);
  statusEl.textContent = '保存中…';
  try {
    const overrides = collectOverrides();
    await chrome.storage.local.set({ [STORAGE_KEY]: overrides });
    const response = await chrome.runtime.sendMessage({ type: 'resyncRules' });

    if (!response?.success) {
      throw new Error(response?.error || '规则同步失败');
    }

    statusEl.textContent = `已保存 ${overrides.length} 条规则`;
  } catch (error) {
    console.error(error);
    statusEl.textContent = `保存失败：${error.message}`;
  } finally {
    setBusy(false);
  }
});

init();

async function init() {
  const { overrides = [] } = await chrome.storage.local.get(STORAGE_KEY);
  if (!overrides.length) {
    addOverrideCard();
  } else {
    overrides.forEach((item) => addOverrideCard(item));
  }
}

function addOverrideCard(data = {}) {
  const fragment = template.content.cloneNode(true);
  const article = fragment.querySelector('article');
  const removeBtn = fragment.querySelector('.remove');
  const typeSelect = fragment.querySelector('.override-type');
  const sourceSelect = fragment.querySelector('.override-source');
  const fileInput = fragment.querySelector('.override-file-input');
  const pickFileBtn = fragment.querySelector('.pick-file');
  const fileNameEl = fragment.querySelector('.file-name');
  const patchUrlInput = fragment.querySelector('.patch-url');
  const patchCodeArea = fragment.querySelector('.patch-code');

  article.querySelector('.override-enabled').checked = data.enabled ?? true;
  article.querySelector('.override-url').value = data.urlFilter ?? '';
  article.querySelector('.override-initiators').value = (data.initiatorDomains || []).join(', ');
  article.querySelector('.override-code').value = data.sourceType === 'inline' ? data.code ?? '' : '';
  patchUrlInput.value = data.pageFilter ?? data.urlFilter ?? '';
  patchCodeArea.value = data.patchCode ?? data.code ?? '';

  const typeValue = data.type ?? TYPE_REDIRECT;
  typeSelect.value = typeValue;
  article.dataset.type = typeValue;
  updateTypeSection(article, typeValue);

  const sourceType = data.sourceType ?? 'inline';
  article.dataset.source = sourceType;
  article.dataset.fileContent = sourceType === 'file' ? data.code ?? '' : '';
  article.dataset.fileName = data.fileName ?? '';

  sourceSelect.value = sourceType;
  updateArticleSource(article, sourceType);
  updateFileSummary(article, fileNameEl);

  typeSelect.addEventListener('change', (event) => {
    const value = event.target.value;
    article.dataset.type = value;
    updateTypeSection(article, value);
  });

  sourceSelect.addEventListener('change', (event) => {
    const value = event.target.value;
    article.dataset.source = value;
    updateArticleSource(article, value);
  });

  pickFileBtn.addEventListener('click', () => {
    fileInput.setAttribute('accept', FILE_ACCEPT);
    fileInput.click();
  });

  fileInput.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const content = await readFileAsText(file);
      article.dataset.fileContent = content;
      article.dataset.fileName = file.name;
    } catch (error) {
      console.error('读取文件失败', error);
      article.dataset.fileContent = '';
      article.dataset.fileName = '';
      statusEl.textContent = `读取 ${file.name} 失败：${error.message}`;
    } finally {
      updateFileSummary(article, fileNameEl);
    }
  });

  removeBtn.addEventListener('click', () => {
    article.remove();
    updateEmptyState();
  });

  overridesContainer.appendChild(fragment);
  updateEmptyState();
}

function collectOverrides() {
  const articles = Array.from(overridesContainer.querySelectorAll('.override-card'));
  return articles.map((article, index) => {
    const enabled = article.querySelector('.override-enabled').checked;
    const type = article.dataset.type || TYPE_REDIRECT;

    if (type === TYPE_PATCH) {
      const pageFilter = article.querySelector('.patch-url').value.trim();
      const patchCode = article.querySelector('.patch-code').value;

      return {
        id: index + 1,
        priority: 1,
        enabled,
        type,
        pageFilter,
        patchCode
      };
    }

    const urlFilter = article.querySelector('.override-url').value.trim();
    const sourceType = article.dataset.source || 'inline';
    const initiatorText = article.querySelector('.override-initiators').value;
    const initiatorDomains = initiatorText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const code =
      sourceType === 'inline'
        ? article.querySelector('.override-code').value
        : article.dataset.fileContent || '';
    const fileName = sourceType === 'file' ? article.dataset.fileName || '' : '';

    return {
      id: index + 1,
      priority: 1,
      enabled,
      type,
      urlFilter,
      code,
      initiatorDomains,
      sourceType,
      fileName
    };
  });
}

function updateEmptyState() {
  if (!overridesContainer.children.length) {
    addOverrideCard();
  }
}

function setBusy(isBusy) {
  addBtn.disabled = isBusy;
  saveBtn.disabled = isBusy;
}

function updateArticleSource(article, source) {
  article.classList.toggle('source-inline', source === 'inline');
  article.classList.toggle('source-file', source === 'file');
}

function updateTypeSection(article, type) {
  article.classList.toggle('type-redirect', type === TYPE_REDIRECT);
  article.classList.toggle('type-patch', type === TYPE_PATCH);
}

function updateFileSummary(article, labelEl) {
  const fileName = article.dataset.fileName;
  const hasContent = Boolean(article.dataset.fileContent);
  labelEl.textContent = hasContent && fileName ? fileName : hasContent ? '已保存的文件内容' : '未选择文件';
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('无法读取文件'));
    reader.readAsText(file);
  });
}

