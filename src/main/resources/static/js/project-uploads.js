const EMIE = window.EMIE;
const uploadFile = (...args) => EMIE.actions.uploadFile(...args);
const fmtSize = (...args) => EMIE.actions.fmtSize(...args);
const formModified = (...args) => EMIE.actions.formModified(...args);
const escHtml = (...args) => EMIE.actions.escHtml(...args);
const escJsString = (...args) => EMIE.actions.escJsString(...args);
const showDownloadOptions = (...args) => EMIE.actions.showDownloadOptions(...args);
const renderAttachmentActions = (...args) => EMIE.actions.renderAttachmentActions(...args);

let activePreviewImage = null;
const presentationImagePayloadCache = new Map();
const presentationImagePayloadCacheLimit = 4;

function createPresentationImageCanvas(image) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, image.naturalWidth);
  canvas.height = Math.max(1, image.naturalHeight);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片转换失败')), 'image/png');
  });
}

async function getPresentationClipboardImage(image) {
  const payload = await getPresentationImagePayload(image);
  const originalBlob = payload.blob;
  const originalType = (originalBlob.type || '').toLowerCase();
  const canWriteOriginal = originalType === 'image/png'
    || (originalType && typeof ClipboardItem.supports === 'function' && ClipboardItem.supports(originalType));
  if (canWriteOriginal) {
    return { type: originalType, blob: originalBlob };
  }

  // 浏览器通常只保证支持 PNG；非 PNG 图片才进行等尺寸转换。
  // 不再缩放图片，避免改变像素尺寸；PNG 原图会走上面的直写路径以保留 DPI 等元数据。
  return { type: 'image/png', blob: await canvasToPngBlob(createPresentationImageCanvas(image)) };
}

function presentationImageSource(image) {
  return image.dataset.fullSrc || image.currentSrc || image.src;
}

function protectedImageHeaders() {
  const token = localStorage.getItem('design_pm_token');
  return token ? { 'X-Auth-Token': token } : {};
}

async function readImageBlob(response) {
  if (!response.ok) throw new Error(`图片请求失败（${response.status}）`);
  const blob = await response.blob();
  const type = (blob.type || '').toLowerCase();
  if (!type.startsWith('image/')) throw new Error('服务器未返回有效图片');
  return blob;
}

function presentationImageFileName(image, mimeType) {
  const extensionByType = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/bmp': '.bmp'
  };
  const extension = extensionByType[mimeType] || '.png';
  let name = (image.alt || image.title || 'EMIE原图').trim()
    .replace(/[\\/:*?"<>|]+/g, '_');
  if (!name) name = 'EMIE原图';
  if (!/\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) name += extension;
  return name;
}

function getPresentationImagePayload(image) {
  const source = presentationImageSource(image);
  let pending = presentationImagePayloadCache.get(source);
  if (pending) return pending;

  while (presentationImagePayloadCache.size >= presentationImagePayloadCacheLimit) {
    presentationImagePayloadCache.delete(presentationImagePayloadCache.keys().next().value);
  }
  pending = fetch(source, {
    headers: protectedImageHeaders(),
    credentials: 'same-origin',
    cache: 'force-cache'
  }).then(async response => {
    const blob = await readImageBlob(response);
    const type = (blob.type || 'image/png').toLowerCase();
    return {
      source,
      blob,
      type,
      fileName: presentationImageFileName(image, type)
    };
  }).catch(error => {
    presentationImagePayloadCache.delete(source);
    throw error;
  });
  presentationImagePayloadCache.set(source, pending);
  return pending;
}

function preparePresentationImageDrag(image) {
  if (image._emiePresentationDragPayload) return;
  getPresentationImagePayload(image).then(payload => {
    if (!image.isConnected || presentationImageSource(image) !== payload.source) return;
    image._emiePresentationDragPayload = payload;
    image.draggable = true;
    image.style.cursor = 'grab';
  }).catch(() => {
    image.draggable = true;
    image.style.cursor = 'grab';
  });
}

function showImageCopyFeedback(image, text) {
  const feedback = image.closest('.modal-overlay')?.querySelector('.ppt-copy-feedback');
  if (!feedback) return;
  feedback.textContent = text;
  window.setTimeout(() => {
    if (feedback.isConnected && feedback.textContent === text) feedback.textContent = '100%';
  }, 1200);
}

// EMIE 项目域：上传、项目详情、子任务工作流、评分与分享
// ==================== 图片预览（Lightbox + 滚轮缩放 + 拖拽平移 + 左右切换）====================
// gallery：同组图片 [{src, name}]，传入时可在预览内用左右箭头/键盘切换；index 为 src 在其中的位置。
function previewImage(src, name, gallery, index, sourceLabel = '') {
  const focusOrigin = document.activeElement;
  let cleanedUp = false;
  const items = Array.isArray(gallery) && gallery.length > 1 ? gallery : null;
  let currentIndex = items ? ((Number(index) || 0) % items.length + items.length) % items.length : 0;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', name ? `图片预览：${name}` : '图片预览');
  overlay.setAttribute('tabindex', '-1');
  overlay.style.cssText = 'z-index:300;background:rgba(255,255,255,.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);overflow:hidden;';
  overlay.onclick = (e) => { if (e.target === overlay) { cleanup(); overlay.remove(); } };

  let scale = 1;
  const minScale = 0.25;
  const maxScale = 10;
  let isDragging = false;
  let dragMoved = false;
  let startX = 0, startY = 0;
  let panX = 0, panY = 0;
  let previewBlobUrl = null;

  const imgWrap = document.createElement('div');
  imgWrap.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center;cursor:grab;user-select:none;overflow:hidden;';
  imgWrap.onclick = function(e) {
    if (e.target === imgWrap && !dragMoved) { cleanup(); overlay.remove(); }
    dragMoved = false;
  };
  imgWrap.onmousedown = function(e) {
    if (scale <= 1) return;
    isDragging = true;
    dragMoved = false;
    startX = e.clientX - panX;
    startY = e.clientY - panY;
    imgWrap.style.cursor = 'grabbing';
    e.preventDefault();
  };

  const img = document.createElement('img');
  img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  img.className = 'ppt-drag-image';
  img.dataset.fullSrc = src;
  img.alt = name || '预览';
  img.draggable = true;
  img.style.cssText = 'max-width:90vw;max-height:90vh;border-radius:8px;box-shadow:0 4px 30px rgba(0,0,0,.5);transition:transform .15s ease;transform:scale(1);pointer-events:auto;user-select:auto;';
  activePreviewImage = img;

  function loadImage(source, label) {
    if (previewBlobUrl) { URL.revokeObjectURL(previewBlobUrl); previewBlobUrl = null; }
    img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    img.dataset.fullSrc = source;
    img.alt = label || '预览';
    img._emiePresentationDragPayload = null;
    overlay.setAttribute('aria-label', label ? `图片预览：${label}` : '图片预览');
    fetch(source, { headers: protectedImageHeaders(), credentials: 'same-origin' })
      .then(readImageBlob)
      .then(blob => {
        if (!overlay.isConnected || img.dataset.fullSrc !== source) return;
        previewBlobUrl = URL.createObjectURL(blob);
        img.src = previewBlobUrl;
      })
      .catch(() => {
        if (overlay.isConnected && img.dataset.fullSrc === source) img.alt = `${label || '图片'}（加载失败）`;
      });
    preparePresentationImageDrag(img);
  }

  loadImage(src, name);
  imgWrap.appendChild(img);

  const zoomLabel = document.createElement('div');
  zoomLabel.className = 'ppt-copy-feedback';
  zoomLabel.style.cssText = 'position:fixed;bottom:30px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.6);color:#fff;padding:6px 16px;border-radius:20px;font-size:13px;z-index:310;pointer-events:none;user-select:none;';
  zoomLabel.textContent = '100%';

  function resetZoom() {
    scale = 1;
    panX = 0;
    panY = 0;
    img.style.transform = 'scale(1)';
    img.style.marginLeft = '0';
    img.style.marginTop = '0';
    imgWrap.style.cursor = 'default';
    zoomLabel.textContent = '100%';
  }

  let counterLabel = null;
  function updateCounter() {
    if (counterLabel) counterLabel.textContent = (currentIndex + 1) + ' / ' + items.length;
  }

  function goTo(newIndex) {
    if (!items) return;
    currentIndex = ((newIndex % items.length) + items.length) % items.length;
    resetZoom();
    const item = items[currentIndex];
    loadImage(item.src, item.name);
    updateCounter();
  }

  if (items) {
    const navBtnStyle = 'position:fixed;top:50%;transform:translateY(-50%);width:44px;height:44px;border-radius:50%;border:none;background:rgba(0,0,0,.45);color:#fff;font-size:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:310;';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.setAttribute('aria-label', '上一张');
    prevBtn.style.cssText = navBtnStyle + 'left:16px;';
    prevBtn.textContent = '‹';
    prevBtn.onclick = e => { e.stopPropagation(); goTo(currentIndex - 1); };

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', '下一张');
    nextBtn.style.cssText = navBtnStyle + 'right:16px;';
    nextBtn.textContent = '›';
    nextBtn.onclick = e => { e.stopPropagation(); goTo(currentIndex + 1); };

    counterLabel = document.createElement('div');
    counterLabel.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.6);color:#fff;padding:5px 14px;border-radius:20px;font-size:13px;z-index:310;pointer-events:none;user-select:none;';
    updateCounter();

    overlay.appendChild(prevBtn);
    overlay.appendChild(nextBtn);
    overlay.appendChild(counterLabel);
  }

  overlay.onwheel = function(e) {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    scale = Math.min(maxScale, Math.max(minScale, scale + delta));
    img.style.transform = 'scale(' + scale + ')';
    imgWrap.style.cursor = scale > 1 ? 'grab' : 'default';
    zoomLabel.textContent = Math.round(scale * 100) + '%';
    // 还原到 1x 时复位位置
    if (scale <= 1) { panX = 0; panY = 0; img.style.marginLeft = '0'; img.style.marginTop = '0'; }
  };

  // 全局鼠标移动和释放（防止拖出图片区域时丢失事件）
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);

  function onMove(e) {
    if (!isDragging) return;
    if (Math.abs(e.clientX - startX - panX) > 4 || Math.abs(e.clientY - startY - panY) > 4) dragMoved = true;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    img.style.marginLeft = panX + 'px';
    img.style.marginTop = panY + 'px';
  }

  function onUp() {
    isDragging = false;
    imgWrap.style.cursor = scale > 1 ? 'grab' : 'default';
  }

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    document.removeEventListener('keydown', onPreviewKeydown, true);
    removalObserver.disconnect();
    if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    if (activePreviewImage === img) activePreviewImage = null;
    if (focusOrigin?.isConnected) requestAnimationFrame(() => focusOrigin.focus({ preventScroll: true }));
  }

  function onPreviewKeydown(e) {
    if (!overlay.isConnected) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      overlay.focus();
      return;
    }
    if (items && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      goTo(currentIndex + (e.key === 'ArrowRight' ? 1 : -1));
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cleanup();
    overlay.remove();
  }

  document.addEventListener('keydown', onPreviewKeydown, true);
  const removalObserver = new MutationObserver(() => {
    if (!overlay.isConnected) cleanup();
  });

  overlay.appendChild(imgWrap);
  overlay.appendChild(zoomLabel);
  if (sourceLabel) {
    const caption = document.createElement('div');
    caption.className = 'image-preview-source';
    caption.textContent = sourceLabel;
    overlay.setAttribute('aria-description', sourceLabel);
    overlay.appendChild(caption);
  }
  document.body.appendChild(overlay);
  removalObserver.observe(document.body, { childList: true });
  requestAnimationFrame(() => overlay.focus({ preventScroll: true }));
}

// 全局点击图片预览委托：同一个 .image-preview 分组内的图片可在预览里左右切换。
document.addEventListener('click', function(e) {
  const img = e.target.closest('.img-clickable');
  if (img) {
    const group = img.closest('.image-preview');
    const siblings = group ? Array.from(group.querySelectorAll('.img-clickable')) : [img];
    const gallery = siblings.map(el => ({ src: el.dataset.fullSrc || el.src, name: el.alt || el.title || '' }));
    const index = siblings.indexOf(img);
    const source = img.dataset.fullSrc || img.src;
    previewImage(source, img.alt || img.title || '', gallery, index, img.closest('[data-file-source]')?.dataset.fileSource);
  }
});

// 缩略图生成失败时自动回退到已授权原图，避免详情卡片出现空白；只回退一次防止错误循环。
document.addEventListener('error', function(e) {
  const img = e.target.closest?.('img.img-clickable');
  if (!img || img.dataset.authRetry === 'true') return;
  img.dataset.authRetry = 'true';
  const token = localStorage.getItem('design_pm_token');
  const source = img.src;
  if (token && source.startsWith(window.location.origin)) {
    fetch(source, { headers: { 'X-Auth-Token': token }, credentials: 'same-origin' })
      .then(readImageBlob)
      .then(blob => { img.src = URL.createObjectURL(blob); })
      .catch(() => {
        if (img.dataset.fullFallback !== 'true' && img.dataset.fullSrc) {
          img.dataset.fullFallback = 'true';
          img.src = img.dataset.fullSrc;
        }
      });
    return;
  }
  if (img.dataset.fullFallback !== 'true' && img.dataset.fullSrc) {
    img.dataset.fullFallback = 'true';
    img.src = img.dataset.fullSrc;
  }
}, true);

// 受保护图片不要让原生 img 直接请求接口（原生请求无法附加 X-Auth-Token）。
// 统一先通过 fetch 取二进制，再把 blob URL 交给 img，兼容 Cookie 和旧 token 会话。
function loadProtectedImage(img) {
  if (img.dataset.authLoading === 'true' || img.dataset.authLoaded === 'true') return;
  const source = img.dataset.authSrc;
  if (!source) return;
  img.dataset.authLoading = 'true';
  const token = localStorage.getItem('design_pm_token');
  const headers = token ? { 'X-Auth-Token': token } : {};
  fetch(source, { headers, credentials: 'same-origin', cache: 'no-cache' })
    .then(response => {
      if (response.status === 202) {
        if (img.dataset.thumbnailRetries === '30') throw new Error('缩略图生成超时');
        img.dataset.thumbnailRetries = String(Number(img.dataset.thumbnailRetries || 0) + 1);
        setTimeout(() => { img.dataset.authLoading = 'false'; loadProtectedImage(img); }, 1000);
        return null;
      }
      return readImageBlob(response);
    })
    .then(blob => {
      if (!blob) return;
      img.src = URL.createObjectURL(blob);
      img.dataset.authLoaded = 'true';
    })
    .catch(() => {
      img.dataset.authError = 'true';
      if (source.includes('/api/files/thumbnail/') && /\.ai(?:\?|$)/i.test(source)) img.hidden = true;
      if (img.dataset.fullSrc && img.src !== img.dataset.fullSrc) img.src = img.dataset.fullSrc;
    })
    .finally(() => { img.dataset.authLoading = 'false'; });
}

const protectedImageViewportObserver = 'IntersectionObserver' in window
  ? new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      protectedImageViewportObserver.unobserve(entry.target);
      loadProtectedImage(entry.target);
    }), { rootMargin: '300px' })
  : null;

function hydrateProtectedImages(root = document) {
  root.querySelectorAll?.('img[data-auth-src]').forEach(img => {
    if (img.dataset.authLoading === 'true' || img.dataset.authLoaded === 'true' || img.dataset.authObserved === 'true') return;
    if (!protectedImageViewportObserver) return loadProtectedImage(img);
    img.dataset.authObserved = 'true';
    protectedImageViewportObserver.observe(img);
  });
}

const protectedImageObserver = new MutationObserver(mutations => {
  mutations.forEach(mutation => mutation.addedNodes.forEach(node => {
    if (node.nodeType === Node.ELEMENT_NODE) hydrateProtectedImages(node);
  }));
});
protectedImageObserver.observe(document.body, { childList: true, subtree: true });
hydrateProtectedImages();

// 放大图激活时，⌘C / Ctrl+C 直接写入原始图片字节。
// PNG 不再经过 Canvas 重编码，从而保留原图 DPI，避免 PowerPoint/WPS 按错误 DPI 放大。
document.addEventListener('keydown', async function(e) {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'c') return;
  const image = activePreviewImage;
  if (!image || !image.isConnected || !image.complete || !image.naturalWidth || !image.naturalHeight) return;

  if (!window.isSecureContext || !window.ClipboardItem || !navigator.clipboard?.write) {
    showImageCopyFeedback(image, '当前地址请右键复制图像');
    return;
  }

  e.preventDefault();
  e.stopImmediatePropagation();
  try {
    const clipboardImage = await getPresentationClipboardImage(image);
    await navigator.clipboard.write([
      new ClipboardItem({ [clipboardImage.type]: clipboardImage.blob })
    ]);
    showImageCopyFeedback(image, '已复制原始图片');
  } catch (_) {
    // 不再选中页面中的图片或调用 execCommand，避免污染随后浏览器右键复制的剪贴板格式。
    showImageCopyFeedback(image, '快捷键复制失败，请右键复制图像');
  }
}, true);

// 鼠标停留时提前读取原图；dragstart 必须同步写入 DataTransfer，不能在拖动开始后再异步 fetch。
document.addEventListener('pointerover', function(e) {
  const image = e.target.closest?.('img.img-clickable, img.ppt-drag-image');
  if (image) preparePresentationImageDrag(image);
});

// 向外部应用同时提供真实 File、Chrome DownloadURL 和标准 URL/HTML 降级格式。
// PowerPoint/WPS 优先接收原始文件 Blob，可保留原图像素、DPI 和宽高比。
document.addEventListener('dragstart', function(e) {
  const image = e.target.closest?.('img.img-clickable, img.ppt-drag-image');
  if (!image || !e.dataTransfer || !image.complete) return;
  const payload = image._emiePresentationDragPayload;
  if (!payload) {
    e.preventDefault();
    preparePresentationImageDrag(image);
    showImageCopyFeedback(image, '原图准备中，请稍后拖拽');
    return;
  }

  try {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.clearData();
    const file = new File([payload.blob], payload.fileName, {
      type: payload.type,
      lastModified: Date.now()
    });
    e.dataTransfer.items?.add(file);
    e.dataTransfer.setData('DownloadURL', `${payload.type}:${payload.fileName}:${payload.source}`);
    e.dataTransfer.setData('text/uri-list', payload.source);
    e.dataTransfer.setData('text/plain', payload.source);
    e.dataTransfer.setData('text/html', `<img src="${payload.source}" alt="${escHtml(payload.fileName)}">`);
    e.dataTransfer.setDragImage(
      image,
      Math.min(40, Math.max(1, image.clientWidth / 2)),
      Math.min(40, Math.max(1, image.clientHeight / 2))
    );
  } catch (_) {
    showImageCopyFeedback(image, '当前浏览器无法拖出原图，请使用复制');
  }
});

// ==================== 文件上传工具（multipart 流式 + 进度条）====================

function showProgressBar(containerId, fileName) {
  const c = document.getElementById(containerId);
  if (!c) return;
  const el = document.createElement('div');
  el.className = 'upload-progress';
  el.id = 'prog_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  el.style.cssText = 'margin-top:6px;background:var(--gray-100);border-radius:6px;overflow:hidden;font-size:11px;';
  el.innerHTML = `<div style="display:flex;justify-content:space-between;padding:2px 8px;color:var(--gray-500);">
    <span>⏳ ${escHtml(fileName)}</span><span class="prog-pct">0%</span>
  </div><div style="height:4px;background:var(--gray-200);border-radius:2px;margin:0 8px 6px;">
    <div class="prog-bar" style="width:0%;height:100%;background:var(--primary);border-radius:2px;transition:width .3s;"></div>
  </div>`;
  c.parentNode.insertBefore(el, c.nextSibling);
  return el.id;
}

function updateProgress(progId, pct) {
  const el = document.getElementById(progId);
  if (!el) return;
  el.querySelector('.prog-pct').textContent = pct + '%';
  el.querySelector('.prog-bar').style.width = pct + '%';
  if (pct >= 100) {
    el.querySelector('span:first-child').textContent = '✅ ' + el.querySelector('span:first-child').textContent.slice(2);
  }
}

function removeProgress(progId) {
  const el = document.getElementById(progId);
  if (el) el.remove();
}

async function handleFileUpload(input, list, maxCount, typeLabel, isImage, sourceInput = input) {
  const files = input?.files || input || [];
  const pendingCount = list._pendingUploadCount || 0;
  if (list.length + pendingCount + files.length > maxCount) {
    window.EMIE.actions.showSystemAlert(typeLabel + '最多上传' + maxCount + '个');
    if (input?.value !== undefined) input.value = '';
    return;
  }
  list._pendingUploadCount = pendingCount + files.length;
  const blocked = ['.sql', '.sh', '.bat', '.cmd', '.exe', '.dll', '.so', '.jar', '.war', '.php', '.asp', '.jsp', '.py', '.vbs', '.ps1', '.msi', '.reg', '.scr'];

  for (const f of files) {
    try {
      const ext = '.' + f.name.split('.').pop()?.toLowerCase();
      if (blocked.includes(ext)) { window.EMIE.actions.showSystemAlert('不允许上传 ' + ext + ' 文件'); continue; }

      const containerId = resolveFileListContext(list, isImage).containerId;
      const barId = showProgressBar(containerId, f.name);
      EMIE.projectState.uploadingCount++;
      try {
        const result = await uploadFile(f, (pct) => updateProgress(barId, pct), sourceInput);
        // 上传成功后先用本地 Blob 立即预览，避免再次请求受保护下载接口时因浏览器原生 img 无法附加 token 而裂图。
        list.push({ name: result.name, url: result.url, size: result.size, storedName: result.storedName, previewUrl: URL.createObjectURL(f) });
        renderFileList(list, typeLabel);
        formModified();
        setTimeout(() => removeProgress(barId), 1500);
      } catch (e) {
        removeProgress(barId);
        window.EMIE.actions.showSystemAlert('上传失败: ' + f.name + ' - ' + e.message);
      } finally {
        EMIE.projectState.uploadingCount--;
      }
    } finally {
      list._pendingUploadCount = Math.max(0, (list._pendingUploadCount || 1) - 1);
    }
  }
  if (input?.value !== undefined) input.value = '';
}

function renderFileList(list, typeLabel) {
  // 交付成果按图片列表渲染，避免文案变化导致缩略图退化成附件列表。
  const isImage = list === EMIE.projectState.deliverImages
    || typeLabel.includes('参考图片') || typeLabel.includes('参考图');
  const context = resolveFileListContext(list, isImage);
  const containerId = context.containerId;
  const c = document.getElementById(containerId);
  if (!c) return;
  if (!list.length) { c.innerHTML = ''; return; }

  // 图片标签无法像 fetch/XHR 一样自动携带 X-Auth-Token，必须使用带认证参数的地址。
  const authUrl = u => EMIE.actions.authenticatedFileUrl ? EMIE.actions.authenticatedFileUrl(u) : u;
  const canRenderAsImage = file => /\.(png|jpe?g|gif|webp|bmp)$/i.test(file?.name || file?.url || '');

  if (isImage) {
    c.innerHTML = `<div class="image-preview">${list.map((img, i) => canRenderAsImage(img)
      ? `<div style="position:relative;display:inline-block;">
        <img src="${escHtml(img.previewUrl || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==')}" ${img.previewUrl ? '' : `data-auth-src="${escHtml(authUrl(img.url))}"`} data-full-src="${escHtml(authUrl(img.url))}" alt="${escHtml(img.name)}" class="img-clickable" draggable="true" loading="lazy" decoding="async" style="width:180px;height:180px;object-fit:contain;border-radius:6px;border:1px solid var(--gray-200);cursor:grab;background:#fff;">
        <button data-emie-action="click:upload-download-options" data-file-url="${escHtml(img.url)}" data-file-name="${escHtml(img.name)}" data-file-size="${img.size || 0}" title="下载选项" style="position:absolute;bottom:2px;right:2px;width:20px;height:20px;border-radius:4px;background:rgba(0,0,0,.5);color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;text-decoration:none;border:none;cursor:pointer;">⬇</button>
        <button style="position:absolute;top:4px;right:4px;width:20px;height:20px;border-radius:50%;border:none;background:var(--danger);color:#fff;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;" data-emie-action="click:upload-remove-file" data-list-key="${context.listKey}" data-file-index="${i}">✕</button>
      </div>`
      : `<div class="file-item" style="width:100%;"><span class="file-item-name">📐 ${escHtml(img.name)}</span><span style="font-size:11px;color:var(--gray-400);">${fmtSize(img.size)}</span>${renderAttachmentActions(img, true)}<button class="remove-file" data-emie-action="click:upload-remove-file" data-list-key="${context.listKey}" data-file-index="${i}">✕</button></div>`).join('')}</div>`;
  } else {
    c.innerHTML = list.map((f, i) =>
      `<div class="file-item"><span class="file-item-name">📎 ${escHtml(f.name)}</span><span style="font-size:11px;color:var(--gray-400);">${fmtSize(f.size)}</span>${renderAttachmentActions(f, true)}<button class="remove-file" data-emie-action="click:upload-remove-file" data-list-key="${context.listKey}" data-file-index="${i}">✕</button></div>`
    ).join('');
  }
}

function resolveFileListContext(list, isImage) {
  if (list === EMIE.projectState.createRefImages) return { listKey: 'createRef', containerId: 'createRefImageList' };
  if (list === EMIE.projectState.createAttachments) return { listKey: 'createAttachment', containerId: 'createAttachmentList' };
  if (list === EMIE.projectState.deliverImages) return { listKey: 'deliverImage', containerId: 'deliverImageList' };
  if (list === EMIE.projectState.deliverAttachments) return { listKey: 'deliverAttachment', containerId: 'deliverAttachmentList' };
  if (list === EMIE.projectState.subTaskRefImages) return { listKey: 'subTaskRef', containerId: 'createRefImageList' };
  if (list === EMIE.projectState.subTaskAttachments) return { listKey: 'subTaskAttachment', containerId: 'createAttachmentList' };
  if (list === EMIE.projectState.editTaskRefImages) return { listKey: 'editTaskRef', containerId: 'createRefImageList' };
  if (list === EMIE.projectState.editTaskAttachments) return { listKey: 'editTaskAttachment', containerId: 'createAttachmentList' };
  if (list === EMIE.projectState.editProjectRefImages) return { listKey: 'editProjectRef', containerId: 'editProjectRefImageList' };
  if (list === EMIE.projectState.editProjectAttachments) return { listKey: 'editProjectAttachment', containerId: 'editProjectAttachmentList' };
  if (list === EMIE.projectState.rejectionImages) return { listKey: 'rejectionImage', containerId: 'rejectImageList' };
  if (list === EMIE.projectState.rejectionAttachments) return { listKey: 'rejectionAttachment', containerId: 'rejectAttachmentList' };
  if (list === EMIE.projectState.changeBonusImages) return { listKey: 'changeBonusImage', containerId: 'changeBonusImageList' };
  if (list === EMIE.projectState.changeBonusAttachments) return { listKey: 'changeBonusAttachment', containerId: 'changeBonusAttachmentList' };
  if (list === EMIE.projectState.materialRefImages) return { listKey: 'materialRefImage', containerId: 'materialRefImageList' };
  if (list === window.EMIE.materialMarket?.packagingFlatImage) return { listKey: 'materialPackagingFlat', containerId: 'packagingFlatList' };
  if (list === window.EMIE.materialMarket?.packagingFoldedImage) return { listKey: 'materialPackagingFolded', containerId: 'packagingFoldedList' };
  if (list === EMIE.projectState.materialAttachments) return { listKey: 'materialAttachment', containerId: 'materialAttachmentList' };
  return {
    listKey: isImage ? 'createRef' : 'createAttachment',
    containerId: isImage ? 'createRefImageList' : 'createAttachmentList'
  };
}

function removeFileItem(listKey, idx) {
  const contexts = {
    createRef: [EMIE.projectState.createRefImages, '参考图片'],
    createAttachment: [EMIE.projectState.createAttachments, '附件'],
    deliverImage: [EMIE.projectState.deliverImages, '交付成果图片'],
    deliverAttachment: [EMIE.projectState.deliverAttachments, '交付附件'],
    subTaskRef: [EMIE.projectState.subTaskRefImages, '参考图片'],
    subTaskAttachment: [EMIE.projectState.subTaskAttachments, '附件'],
    editTaskRef: [EMIE.projectState.editTaskRefImages, '编辑参考图片'],
    editTaskAttachment: [EMIE.projectState.editTaskAttachments, '编辑附件'],
    editProjectRef: [EMIE.projectState.editProjectRefImages, '编辑项目参考图片'],
    editProjectAttachment: [EMIE.projectState.editProjectAttachments, '编辑项目附件'],
    rejectionImage: [EMIE.projectState.rejectionImages, '驳回参考图'],
    rejectionAttachment: [EMIE.projectState.rejectionAttachments, '驳回附件'],
    changeBonusImage: [EMIE.projectState.changeBonusImages, '修改参考图'],
    changeBonusAttachment: [EMIE.projectState.changeBonusAttachments, '修改附件'],
    materialRefImage: [EMIE.projectState.materialRefImages, '参考图片'],
    materialPackagingFlat: [window.EMIE.materialMarket?.packagingFlatImage, '包装展开图'],
    materialPackagingFolded: [window.EMIE.materialMarket?.packagingFoldedImage, '折叠效果图'],
    materialAttachment: [EMIE.projectState.materialAttachments, '附件']
  };
  const context = contexts[listKey];
  if (!context) return;
  const [list, typeLabel] = context;
  if (idx >= 0 && idx < list.length) {
    list.splice(idx, 1);
  }
  renderFileList(list, typeLabel);
}

function handleCreateRefImages(input) { handleFileUpload(input, EMIE.projectState.createRefImages, 6, '参考图片', true); }
function handleCreateAttachments(input) { handleFileUpload(input, EMIE.projectState.createAttachments, 5, '附件', false); }
function handleDeliverImages(input) { handleFileUpload(input, EMIE.projectState.deliverImages, 6, '交付成果图片', true); }
function handleDeliverAttachments(input) { handleFileUpload(input, EMIE.projectState.deliverAttachments, 5, '交付附件', false); }

// 全局拖拽上传：所有 .upload-area 根据其隐藏 input 自动复用现有上传逻辑。
function handleUploadDrop(input, files) {
  const id = input?.id || '';
  const config = {
    createRefImageInput: [EMIE.projectState.createRefImages, 6, '参考图片', true],
    createAttachmentInput: [EMIE.projectState.createAttachments, 5, '附件', false],
    subTaskRefImageInput: [EMIE.projectState.subTaskRefImages, 6, '参考图片', true],
    subTaskAttachmentInput: [EMIE.projectState.subTaskAttachments, 5, '附件', false],
    editRefImageInput: [EMIE.projectState.editTaskRefImages, 6, '编辑参考图片', true],
    editAttachmentInput: [EMIE.projectState.editTaskAttachments, 9, '编辑附件', false],
    editProjectRefImageInput: [EMIE.projectState.editProjectRefImages, 6, '编辑项目参考图片', true],
    editProjectAttachmentInput: [EMIE.projectState.editProjectAttachments, 5, '编辑项目附件', false],
    deliverImageInput: [EMIE.projectState.deliverImages, 6, '交付成果图片', true],
    deliverAttachmentInput: [EMIE.projectState.deliverAttachments, 5, '交付附件', false],
    correctDeliverImageInput: [EMIE.projectState.deliverImages, 6, '交付成果图片', true],
    correctDeliverAttachmentInput: [EMIE.projectState.deliverAttachments, 5, '交付附件', false],
    rejectImageInput: [EMIE.projectState.rejectionImages, 6, '驳回参考图', true],
    rejectAttachmentInput: [EMIE.projectState.rejectionAttachments, 5, '驳回附件', false],
    changeBonusImageInput: [EMIE.projectState.changeBonusImages, 6, '修改参考图', true],
    changeBonusAttachmentInput: [EMIE.projectState.changeBonusAttachments, 5, '修改附件', false],
    materialRefImageInput: [EMIE.projectState.materialRefImages, 6, '参考图片', true],
    materialAttachmentInput: [EMIE.projectState.materialAttachments, 5, '附件', false],
  }[id];
  if (config) handleFileUpload(files, ...config, input);
}

document.addEventListener('dragover', event => {
  const zone = event.target.closest?.('.upload-area');
  if (!zone) return;
  event.preventDefault();
  zone.classList.add('drag-over');
  event.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('dragleave', event => {
  const zone = event.target.closest?.('.upload-area');
  if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('drag-over');
});
document.addEventListener('drop', event => {
  const zone = event.target.closest?.('.upload-area');
  if (!zone) return;
  event.preventDefault();
  zone.classList.remove('drag-over');
  const input = zone.querySelector('input[type="file"]');
  if (input && event.dataTransfer?.files?.length) handleUploadDrop(input, event.dataTransfer.files);
});

// 剪贴板图片上传：从飞书、微信或截图工具复制图片后，鼠标移入上传框并直接粘贴。
// 仅处理剪贴板中的真实图片 Blob，不读取或上传剪贴板文本，避免影响原有输入框。
let activeUploadZone = null;
document.addEventListener('mouseover', event => {
  const zone = event.target.closest?.('.upload-area');
  if (zone) activeUploadZone = zone;
});
document.addEventListener('paste', event => {
  const zone = event.target.closest?.('.upload-area') || activeUploadZone;
  const item = Array.from(event.clipboardData?.items || []).find(entry => entry.kind === 'file' && /^image\//i.test(entry.type));
  if (!zone || !item) return;
  const input = zone.querySelector('input[type="file"]');
  const blob = item.getAsFile();
  if (!input || !blob) return;
  event.preventDefault();
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const file = new File([blob], `粘贴图片-${Date.now()}.${ext}`, { type: blob.type, lastModified: Date.now() });
  handleUploadDrop(input, [file]);
});


EMIE.registerActions({
  previewImage,
  showProgressBar,
  updateProgress,
  removeProgress,
  handleFileUpload,
  renderFileList,
  resolveFileListContext,
  removeFileItem,
  handleCreateRefImages,
  handleCreateAttachments,
  handleDeliverImages,
  handleDeliverAttachments,
  handleUploadDrop,
});

const registerEventAction = EMIE.actions.registerEventAction;
if (registerEventAction) {
  registerEventAction('upload-download-options', (event, element) => {
    event.stopPropagation();
    showDownloadOptions(element.dataset.fileUrl, element.dataset.fileName, Number(element.dataset.fileSize) || 0);
  });
  registerEventAction('upload-remove-file', (_event, element) =>
    removeFileItem(element.dataset.listKey, Number(element.dataset.fileIndex)));
}

EMIE.registerModule('projectUploads', {
  previewImage,
  handleFileUpload,
  renderFileList,
  removeFileItem,
  handleCreateRefImages,
  handleCreateAttachments,
  handleDeliverImages,
  handleDeliverAttachments,
  handleUploadDrop,
});
