// Initialize Foundation framework if available
if (typeof window.Foundation !== 'undefined') {
  $(document).foundation();
} else {
  console.warn('Foundation framework not available');
}

// Debug mode - set to false for production
const DEBUG_MODE = false;

// Configuration constants
const CONFIG = {
    FONT_SIZE_SMALL_THRESHOLD: 13,      // Font sizes <= this get smoothing
    FONT_SIZE_MIN: 8,                   // Minimum allowed font size
    FONT_SIZE_MAX: 24,                  // Maximum allowed font size
    FONT_SIZE_DEFAULT: 12,              // Default font size
    LINE_LENGTH_MIN: 1,                 // Minimum line length
    LINE_LENGTH_DEFAULT: 77,            // Default line length
    MAX_HISTORY_ITEMS: 20,              // Maximum history items to store
    PROCESSING_DEBOUNCE_MS: 300,        // Debounce delay for text processing
    COPY_FEEDBACK_DURATION_MS: 1500,    // How long to show copy feedback
    AUTO_SAVE_INDICATOR_MS: 2000,       // How long to show auto-save indicator
    DRAG_FLAG_RESET_MS: 150,            // Delay before resetting drag flag
    LINE_HEIGHT_SMALL: 1.5,             // Line height for small fonts
    LINE_HEIGHT_DEFAULT: 1.45,          // Default line height
    LINE_HEIGHT_LARGE: 1.35,            // Line height for large fonts
    FONT_SIZE_LARGE_THRESHOLD: 20,      // Font sizes >= this are considered large
    BMC_NUDGE_INITIAL_DELAY_MS: 15000,  // (Tidak terpakai)
    BMC_NUDGE_MIN_INTERVAL_MS: 20000,   // (Tidak terpakai)
    BMC_NUDGE_MAX_INTERVAL_MS: 60000,   // (Tidak terpakai)
    BMC_NUDGE_ANIMATION_MS: 800         // (Tidak terpakai)
};

// Typographic Golden Scale - Hand-picked sizes optimized for readability
const TYPOGRAPHIC_SCALE = [8, 10, 12, 15, 19, 24];

let scaleEnabled = false;
let lastProcessedText = '';
let processingTimeout = null;

/**
 * Updates the font size of the output display and applies appropriate styling
 * Stores the font size in localStorage for persistence
 * @returns {void}
 */
function updateFontSize() {
  const fontSize = parseInt($('#font-label').val()) || CONFIG.FONT_SIZE_DEFAULT;
  $('#output').css('font-size', fontSize + 'px');
  
  // Apply font smoothing for smaller sizes to make them more rounded
  if (fontSize <= CONFIG.FONT_SIZE_SMALL_THRESHOLD) {
    $('#output').addClass('font-smoothed');
  } else {
    $('#output').removeClass('font-smoothed');
  }
  
  // Apply size-aware line-height classes
  applySizeClasses(fontSize);
  
  // Store the font size in localStorage
  try {
    localStorage.setItem('chatlogFontSize', fontSize.toString());
  } catch (e) {
    console.warn('Could not save font size to localStorage:', e);
  }
}


/**
 * Checks if a font size is part of the typographic golden scale
 * @param {number} fontSize - The font size to check
 * @returns {boolean} True if the size is in the golden scale
 */
function isTypographicGolden(fontSize) {
  return TYPOGRAPHIC_SCALE.includes(fontSize);
}

/**
 * Gets the next size in the typographic golden scale
 * @param {number} currentSize - The current font size
 * @param {string} direction - Direction to move ('up' or 'down')
 * @returns {number} The next golden size, or current size if at boundary
 */
function getNextGoldenSize(currentSize, direction = 'up') {
  const index = TYPOGRAPHIC_SCALE.indexOf(currentSize);
  if (index === -1) return currentSize; // Not a golden size
  
  if (direction === 'up' && index < TYPOGRAPHIC_SCALE.length - 1) {
    return TYPOGRAPHIC_SCALE[index + 1];
  } else if (direction === 'down' && index > 0) {
    return TYPOGRAPHIC_SCALE[index - 1];
  }
  return currentSize;
}

/**
 * Finds the nearest typographic golden size to a given number
 * @param {number} n - The number to find nearest golden size for
 * @returns {number} The closest golden scale size
 */
function nearestGolden(n) {
  return TYPOGRAPHIC_SCALE.reduce((best, v) =>
    Math.abs(v - n) < Math.abs(best - n) ? v : best
  , TYPOGRAPHIC_SCALE[0]);
}

function percentDelta(a, b) { 
  return ((b - a) / a * 100).toFixed(1); 
}

function goldenHintHTML(scale) {
  return scale.map(s => `${s}px`).join(' → ');
}

function applySizeClasses(px) {
  $('#output').toggleClass('is-small', px <= CONFIG.FONT_SIZE_DEFAULT);
  $('#output').toggleClass('is-large', px >= CONFIG.FONT_SIZE_LARGE_THRESHOLD);
}

// Debug function to print scale's % deltas (handy for meta inspection)
function printScaleDeltas() {
  console.table(
    TYPOGRAPHIC_SCALE.slice(0, -1).map((s, i) => {
      const t = TYPOGRAPHIC_SCALE[i+1];
      return { from: s, to: t, percent: +(((t-s)/s)*100).toFixed(1) };
    })
  );
}

/**
 * Trims transparent pixels from the edges of a canvas
 * Used to create tighter crops of the generated chat log images
 * @param {HTMLCanvasElement} canvas - The canvas to trim
 * @returns {HTMLCanvasElement} A new canvas with trimmed content
 */
function trimCanvas(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imgData.data;
  let top = null,
    bottom = null,
    left = null,
    right = null;

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      let alpha = pixels[(y * canvas.width + x) * 4 + 3];
      if (alpha > 0) {
        top = y;
        break;
      }
    }
    if (top !== null) break;
  }

  for (let y = canvas.height - 1; y >= 0; y--) {
    for (let x = 0; x < canvas.width; x++) {
      let alpha = pixels[(y * canvas.width + x) * 4 + 3];
      if (alpha > 0) {
        bottom = y;
        break;
      }
    }
    if (bottom !== null) break;
  }

  for (let x = 0; x < canvas.width; x++) {
    for (let y = 0; y < canvas.height; y++) {
      let alpha = pixels[(y * canvas.width + x) * 4 + 3];
      if (alpha > 0) {
        left = x;
        break;
      }
    }
    if (left !== null) break;
  }

  for (let x = canvas.width - 1; x >= 0; x--) {
    for (let y = 0; y < canvas.height; y++) {
      let alpha = pixels[(y * canvas.width + x) * 4 + 3];
      if (alpha > 0) {
        right = x;
        break;
      }
    }
    if (right !== null) break;
  }

  if (top !== null && bottom !== null && left !== null && right !== null) {
    let trimmedCanvas = document.createElement("canvas");
    trimmedCanvas.width = right - left + 1;
    trimmedCanvas.height = bottom - top + 1;
    trimmedCanvas.getContext("2d", { willReadFrequently: true }).putImageData(
      ctx.getImageData(left, top, trimmedCanvas.width, trimmedCanvas.height),
      0, 0
    );
    return trimmedCanvas;
  } else {
    return canvas;
  }
}

/**
 * Generates a filename for the downloaded chat log image
 * Format: MM-DD-YYYY_HH-MM-SS_chatlog.png
 * @returns {string} The generated filename
 */
function generateFilename() {
  return new Date()
    .toLocaleString()
    .replaceAll(",", "_")
    .replaceAll(" ", "_")
    .replaceAll("/", "-")
    .replace("__", "_")
    .replaceAll(":", "-") + "_chatlog.png";
}

/**
 * Exports the formatted chat log as a PNG image
 * Handles cleanup of UI elements, canvas generation, and file download
 * Saves the current chat log to history automatically
 * @returns {void}
 */
function downloadOutputImage() {
  // QoL: clear any active selections before generating the image
  let hadColoringMode = false;
  try {
    if (window.ColorPalette && typeof window.ColorPalette.clearSelections === 'function') {
      window.ColorPalette.clearSelections();
    } else {
      // Fallback: remove selection class directly
      document.querySelectorAll('.selected-for-coloring').forEach(el => el.classList.remove('selected-for-coloring'));
    }
    const $out = $("#output");
    hadColoringMode = $out.hasClass('coloring-mode');
    if (hadColoringMode) {
      $out.removeClass('coloring-mode');
    }
  } catch (e) {
    // Non-fatal; continue with export
  }

  // Defer the actual export to the next frame so DOM updates (class removals) are applied
  setTimeout(() => {
    const text = $('#chatlogInput').val().trim();
    if (text) {
      saveToHistory(text);
      refreshHistoryPanel();
    }

    // MODIFIKASI: Target elemen baru untuk download
    const outputContainer = $("#imageOutputContainer");
    
    // Jika tidak ada background image, download #output seperti biasa
    if (!outputContainer.css('background-image') || outputContainer.css('background-image') === 'none') {
        console.warn("Tidak ada background image, men-download #output saja.");
        downloadElementAsImage($("#output"), hadColoringMode);
        return;
    }

    // Jika ada background image, download #imageOutputContainer
    console.log("Background image terdeteksi, men-download #imageOutputContainer.");
    downloadElementAsImage(outputContainer, hadColoringMode, true);

  }, 0);
}

/**
 * Fungsi helper baru untuk menangani logika download domtoimage
 * @param {jQuery} $element - Elemen jQuery yang akan di-download (bisa #output or #imageOutputContainer)
 * @param {boolean} hadColoringMode - Status coloring mode sebelumnya
 * @param {boolean} isContainerDownload - Flag jika kita men-download container (untuk trim)
 */
function downloadElementAsImage($element, hadColoringMode, isContainerDownload = false) {
  showLoadingIndicator();
  
  const elementNode = $element[0];
  let height, width;

  if (isContainerDownload) {
    // Untuk container, gunakan ukuran 800x600 yang sudah kita set
    width = 800;
    height = 600;
  } else {
    // Untuk #output saja, gunakan scrollHeight
    height = elementNode.scrollHeight; // Gunakan scrollHeight untuk tinggi penuh
    width = $element.width();
  }
  
  // Simpan padding asli jika itu #output
  const originalPadding = (isContainerDownload) ? null : $element.css('padding-bottom');
  if (originalPadding) {
    $element.css('padding-bottom', '100px'); // Padding ekstra untuk #output
  }

  // Configure dom-to-image with CORS handling
  const domtoimageOptions = window.CORSHandler ? 
    window.CORSHandler.getDomToImageOptions({
      width: width,
      height: height,
      style: {
        transform: 'scale(1)',
        transformOrigin: "top left",
      },
      filter: function(node) {
        if (node.classList && node.classList.contains('selected-for-coloring')) return false;
        return true;
      }
    }) : {
      width: width,
      height: height,
      style: {
        transform: 'scale(1)',
        transformOrigin: "top left",
      },
      filter: function(node) {
        if (node.tagName === 'LINK' && node.href && 
            (node.href.includes('cdnjs.cloudflare.com') || 
             node.href.includes('fonts.googleapis.com'))) {
          return false;
        }
        if (node.classList && node.classList.contains('selected-for-coloring')) return false;
        return true;
      },
      imagePlaceholder: 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iI2Y0ZjRmNCIvPjwvc3ZnPg=='
    };

  // Try with original element
  if (typeof domtoimage === 'undefined') {
    console.error('domtoimage library not loaded');
    alert('Image generation library not available. Please refresh the page and try again.');
    hideLoadingIndicator();
    if (hadColoringMode) $("#output").addClass('coloring-mode');
    return;
  }
  
  domtoimage.toBlob(elementNode, domtoimageOptions).then(function(blob) {
    if (originalPadding) $element.css('padding-bottom', originalPadding);
    processGeneratedBlob(blob, hadColoringMode, isContainerDownload);
  }).catch(function(error) {
    console.error("Error generating image with original element:", error);
    
    // Fallback error handling (sama seperti sebelumnya)
    if (error.message && (error.message.includes('SecurityError') || 
                          error.message.includes('cssRules') || 
                          error.message.includes('Cannot access rules'))) {
      
      console.log("Attempting fallback with clean element...");
      const cleanElement = window.CORSHandler ? 
        window.CORSHandler.createCleanOutput(elementNode) : 
        elementNode.cloneNode(true);
      
      const externalLinks = cleanElement.querySelectorAll('link[rel="stylesheet"]');
      externalLinks.forEach(link => {
        if (link.href && (link.href.includes('cdnjs.cloudflare.com') || 
                         link.href.includes('fonts.googleapis.com'))) {
          link.remove();
        }
      });
      
      if (typeof domtoimage === 'undefined') {
        console.error('domtoimage library not loaded');
        alert('Image generation library not available. Please refresh the page and try again.');
        hideLoadingIndicator();
        if (hadColoringMode) $("#output").addClass('coloring-mode');
        return;
      }
      
      domtoimage.toBlob(cleanElement, domtoimageOptions).then(function(blob) {
        if (originalPadding) $element.css('padding-bottom', originalPadding);
        processGeneratedBlob(blob, hadColoringMode, isContainerDownload);
      }).catch(function(fallbackError) {
        console.error("Fallback also failed:", fallbackError);
        handleImageGenerationError(error, hadColoringMode);
      });
    } else {
      handleImageGenerationError(error, hadColoringMode);
    }
  });
}


function processGeneratedBlob(blob, hadColoringMode, isContainerDownload) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = URL.createObjectURL(blob);

  img.onload = function() {
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);

    // Hanya trim jika kita men-download #output saja (bukan container)
    const canvasToSave = (isContainerDownload) ? canvas : trimCanvas(canvas);
    
    canvasToSave.toBlob(function(finalBlob) {
      window.saveAs(finalBlob, generateFilename());
      hideLoadingIndicator();
      if (hadColoringMode) $("#output").addClass('coloring-mode');
    });
  };

  img.onerror = function() {
    console.error("Error loading generated image");
    alert("There was an error processing the generated image. Please try again.");
    hideLoadingIndicator();
    if (hadColoringMode) $("#output").addClass('coloring-mode');
  };
}

function handleImageGenerationError(error, hadColoringMode) {
  console.error("Error generating image:", error);
  
  let errorMessage = "There was an error generating the image. Please try again.";
  
  if (error.message && error.message.includes('SecurityError')) {
    errorMessage = "Unable to access external resources. The image may be generated without some styling.";
  } else if (error.message && error.message.includes('cssRules')) {
    errorMessage = "Some external styles could not be loaded. The image will be generated with available styles.";
  }
  
  alert(errorMessage);
  hideLoadingIndicator();
  if (hadColoringMode) $("#output").addClass('coloring-mode');
}


function showLoadingIndicator() {
  if ($('#loadingIndicator').length === 0) {
    $('body').append(`
      <div id="loadingIndicator" class="loading-overlay">
        <div class="loading-dialog">
          <div class="spinner"></div>
          <p class="loading-text">Generating image...</p>
        </div>
      </div>
    `);
  } else {
    $('#loadingIndicator').show();
  }
}

function hideLoadingIndicator() {
  $('#loadingIndicator').hide();
}

function showAutoSaveIndicator() {
  // Remove existing indicator
  $('.auto-save-indicator').remove();
  
  // Create and show new indicator
  const indicator = $('<div class="auto-save-indicator">Settings saved</div>');
  $('body').append(indicator);
  
  // Remove after 2 seconds
  setTimeout(() => {
    indicator.fadeOut(300, function() {
      $(this).remove();
    });
  }, 2000);
}

/**
 * Toggles the black background on the output display
 * @returns {void}
 */
function toggleBackground() {
  $("#output").toggleClass("background-active");
  if (typeof processOutput === 'function') {
    processOutput();
  }
}

function autoResizeTextarea() {
  this.style.height = 'auto';
  this.style.height = (this.scrollHeight) + 'px';

  const currentText = $(this).val();
  if (currentText === lastProcessedText) return;

  clearTimeout(processingTimeout);
  processingTimeout = setTimeout(() => {
    lastProcessedText = currentText;
    if (typeof processOutput === 'function') {
      processOutput();
    }
  }, CONFIG.PROCESSING_DEBOUNCE_MS);
}

/**
 * Copies text to clipboard with fallback for older browsers
 * Shows visual feedback on the button element
 * @param {string} text - The text to copy to clipboard
 * @param {HTMLElement} button - The button element to show feedback on
 * @returns {void}
 */
function copyToClipboard(text, button) {

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text)
      .then(() => {
        showCopySuccess(button);
      })
      .catch(err => {
        console.log('Clipboard API failed, trying fallback', err);
        copyUsingFallback(text, button);
      });
  } else {

    copyUsingFallback(text, button);
  }
}

function copyUsingFallback(text, button) {
  try {

    const textarea = document.createElement('textarea');
    textarea.value = text;

    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);

    textarea.focus();
    textarea.select();

    const successful = document.execCommand('copy');
    document.body.removeChild(textarea);

    if (successful) {
      showCopySuccess(button);
    } else {
      showCopyError(button);
    }
  } catch (err) {
    console.error('Fallback copy failed:', err);
    showCopyError(button);
  }
}

function showCopySuccess(button) {
  const $btn = $(button);
  const originalBg = $btn.css("background-color");
  const originalText = $btn.html(); // Simpan HTML agar icon tidak hilang

  $btn.css("background-color", "#a8f0c6").html("Copied!");

  setTimeout(() => {
    $btn.css("background-color", originalBg).html(originalText);
  }, CONFIG.COPY_FEEDBACK_DURATION_MS);
}

function showCopyError(button) {
  const $btn = $(button);
  const originalBg = $btn.css("background-color");
  const originalText = $btn.html(); // Simpan HTML

  $btn.css("background-color", "#f0a8a8").html("Failed!");

  setTimeout(() => {
    $btn.css("background-color", originalBg).html(originalText);
  }, CONFIG.COPY_FEEDBACK_DURATION_MS);
}

function handleKeyboardShortcuts(e) {
  // Keyboard shortcuts removed as requested
}

function initTooltips() {

  $('.info-bracket').hover(
    function() {
      $(this).find('.tooltip-text').fadeIn(200);
    },
    function() {
      $(this).find('.tooltip-text').fadeOut(200);
    }
  );
}

/**
 * Saves a chat log to local storage history
 * Maintains a maximum of CONFIG.MAX_HISTORY_ITEMS entries
 * Handles quota exceeded errors gracefully
 * @param {string} text - The chat log text to save
 * @returns {void}
 */
function saveToHistory(text) {
  try {
    if (!text || !text.trim()) return;

    let history = [];
    try {
      const storedHistory = localStorage.getItem('chatlogHistory');
      if (storedHistory) {
        history = JSON.parse(storedHistory);
        if (!Array.isArray(history)) {
          console.warn('Invalid history format, resetting...');
          history = [];
        }
      }
    } catch (e) {
      console.error('Error reading history:', e);
      history = [];
    }

    history = history.filter(item => item !== text);
    history.unshift(text);

    const MAX_HISTORY = CONFIG.MAX_HISTORY_ITEMS;
    if (history.length > MAX_HISTORY) {
      history = history.slice(0, MAX_HISTORY);
    }

    try {
      localStorage.setItem('chatlogHistory', JSON.stringify(history));
    } catch (e) {
      if (e.name === 'QuotaExceededError') {

        history = history.slice(0, Math.floor(MAX_HISTORY / 2));
        try {
          localStorage.setItem('chatlogHistory', JSON.stringify(history));
        } catch (e2) {
          console.error('Failed to save history after cleanup:', e2);
        }
      } else {
        console.error('Error saving history:', e);
      }
    }
  } catch (e) {
    console.error('Error in saveToHistory:', e);
  }
}

/**
 * Loads chat log history from local storage
 * @returns {Array<string>} Array of historical chat log texts
 */
function loadHistory() {
  try {
    const history = JSON.parse(localStorage.getItem('chatlogHistory') || '[]');
    return Array.isArray(history) ? history : [];
  } catch (e) {
    console.error('Error loading history:', e);
    return [];
  }
}

function toggleHistoryPanel() {
  const panel = document.getElementById('historyPanel');
  const isOpen = panel.classList.contains('open');

  panel.classList.toggle('open');
  // After toggle, the state is opposite of isOpen, so aria-hidden should match the old state
  panel.setAttribute('aria-hidden', isOpen);

  const tab = document.querySelector('.history-tab');
  tab.setAttribute('aria-expanded', !isOpen);
  tab.setAttribute('aria-label', isOpen ? 'Open chat history' : 'Close chat history');

  // Hide/show the history tab when panel is open/closed
  if (!isOpen) {
    tab.classList.add('hidden');
  } else {
    tab.classList.remove('hidden');
  }

  if (!isOpen) {
    const firstItem = panel.querySelector('.history-item');
    if (firstItem) firstItem.focus();
  }
}

// Add click-outside-to-close functionality for history panel
document.addEventListener('click', (e) => {
  const historyPanel = document.getElementById('historyPanel');
  const historyTab = document.querySelector('.history-tab');
  
  if (!e.target.closest('#historyPanel, .history-tab') && historyPanel.classList.contains('open')) {
    // Close the history panel by calling the toggle function
    toggleHistoryPanel();
  }
});

/**
 * Clears all chat log history after user confirmation
 * @returns {void}
 */
function clearHistory() {
  if (confirm('Are you sure you want to clear all chat history?')) {
    localStorage.removeItem('chatlogHistory');
    refreshHistoryPanel();
  }
}

/**
 * Refreshes the history panel UI with current history items
 * Applies formatting to each history item for preview
 * @returns {void}
 */
function refreshHistoryPanel() {
  const $historyItems = $('.history-items');
  const $loading = $('<div class="history-loading">Loading history...</div>');
  const $empty = $('<div class="history-empty">No history items</div>');

  $historyItems.empty().append($loading.addClass('active'));

  try {
    const history = loadHistory();

    if (history.length === 0) {
      $loading.removeClass('active');
      $historyItems.append($empty.addClass('active'));
      return;
    }

    const $items = history.map((text, index) => {
      const $item = $('<div class="history-item" role="button" tabindex="0" aria-label="Load chatlog from history"></div>');
      $item.data('index', index);

      const $textContainer = $('<div class="history-item-text"></div>');

      const lines = text.split('\n');
      const formattedLines = lines.map(line => {

        if (typeof processLine === 'function') {
          return processLine(line);
        }
        return line;
      });

      $textContainer.html(formattedLines.join('<br>'));
      $item.append($textContainer);

      return $item;
    });

    $loading.removeClass('active');
    $historyItems.append($items);

  } catch (e) {
    console.error('Error refreshing history panel:', e);
    $loading.removeClass('active');
    $historyItems.append($('<div class="history-error">Error loading history</div>'));
  }
}

/**
 * Escapes HTML special characters to prevent XSS attacks
 * @param {string} unsafe - The string containing potentially unsafe HTML
 * @returns {string} The escaped string safe for HTML insertion
 */
function escapeHtml(unsafe) {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function toggleChangelogPanel() {
    // Fungsi ini sekarang dikontrol oleh listener kustom di index.html
    // untuk panel guide.
    const panel = document.getElementById('changelogPanel');
    if (!panel) return;
    const isOpen = panel.classList.contains('open');

    panel.classList.toggle('open');
    panel.setAttribute('aria-hidden', isOpen);

    const tab = document.querySelector('#guideTab'); // ID sudah diubah ke guideTab
    if (tab) {
        tab.setAttribute('aria-expanded', !isOpen);
        tab.setAttribute('aria-label', isOpen ? 'Open usage guide' : 'Close usage guide');
    }
}

$(document).ready(function() {
  // Initialize ColorPalette after all scripts are loaded
  if (typeof window.ColorPalette !== 'undefined') {
    window.ColorPalette.init();
  } else {
    console.warn('ColorPalette not available, initialization skipped');
  }

  // Check for required dependencies and provide fallbacks
  if (typeof window.foundation === 'undefined' && typeof window.Foundation === 'undefined') {
    console.warn('Foundation.js not loaded - UI components may not work properly');
  }

  if (typeof window.domtoimage === 'undefined') {
    console.warn('dom-to-image-more.js not loaded - image download feature will be unavailable');
  }

  if (typeof window.saveAs === 'undefined') {
    console.warn('FileSaver.js not loaded - file download feature will be unavailable');
  }

  function getCharacterList() {
    return JSON.parse(localStorage.getItem('characterNameList') || '[]');
  }
  function saveCharacterList(list) {
    localStorage.setItem('characterNameList', JSON.stringify(list));
  }
  function renderCharacterDropdown() {
    const dropdown = $('#characterNameDropdown');
    const list = getCharacterList();
    if (list.length === 0) {
      dropdown.html('<div style="padding: 8px; color: #888;">No characters saved</div>');
      return;
    }
    dropdown.html(list.map(name =>
      `<div class="character-dropdown-item" style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; cursor: pointer;">
        <span class="character-name-select">${$('<div>').text(name).html()}</span>
        <button class="remove-character-btn" data-name="${$('<div>').text(name).html()}" style="background: none; border: none; color: #c00; font-size: 16px; cursor: pointer;">&times;</button>
      </div>`
    ).join(''));
  }

  $('#addCharacterBtn').on('click', function() {
    const val = $('#characterNameInput').val().trim();
    if (!val) return;
    let list = getCharacterList();
    if (!list.includes(val)) {
      list.push(val);
      saveCharacterList(list);
      renderCharacterDropdown();
    }
    $('#characterNameInput').val('');
  });

  $('#showCharacterListBtn').on('click', function(e) {
    e.stopPropagation();
    const dropdown = $('#characterNameDropdown');
    if (dropdown.is(':visible')) {
      dropdown.hide();
    } else {
      renderCharacterDropdown();
      dropdown.show();
    }
  });

  $(document).on('click', '.character-name-select', function() {
    const name = $(this).text();
    $('#characterNameInput').val(name);
    $('#characterNameDropdown').hide();
    localStorage.setItem('chatlogCharacterName', name);
    if (typeof applyFilter === 'function') applyFilter();
  });

  $(document).on('click', '.remove-character-btn', function(e) {
    e.stopPropagation();
    const name = $(this).data('name');
    let list = getCharacterList().filter(n => n !== name);
    saveCharacterList(list);
    renderCharacterDropdown();
  });

  $(document).on('click', function(e) {
    if (!$(e.target).closest('.input-group').length) {
      $('#characterNameDropdown').hide();
    }
  });

  $('#characterNameInput').on('keydown', function(e) {
    if (e.key === 'Escape') {
      $('#characterNameDropdown').hide();
    }
  });

  // Initialize font size from localStorage or default
  $('#font-label').val(localStorage.getItem('chatlogFontSize') || CONFIG.FONT_SIZE_DEFAULT);
  $('#lineLengthInput').val(localStorage.getItem('chatlogLineLength') || CONFIG.LINE_LENGTH_DEFAULT);
  $('#characterNameInput').val(localStorage.getItem('chatlogCharacterName') || '');

  // Update golden hint
  $('.golden-sizes-hint').html(goldenHintHTML(TYPOGRAPHIC_SCALE));

  updateFontSize();

  initTooltips();

  refreshHistoryPanel();

  // toggleHistoryPanel() is already defined globally above

  $('#font-label').on('input', function() {
    const value = parseInt($(this).val()) || CONFIG.FONT_SIZE_DEFAULT;
    // Ensure value is within valid range
    if (value < CONFIG.FONT_SIZE_MIN) $(this).val(CONFIG.FONT_SIZE_MIN);
    if (value > CONFIG.FONT_SIZE_MAX) $(this).val(CONFIG.FONT_SIZE_MAX);
    
    // Font size is now stored automatically in updateFontSize()
    updateFontSize();
    
    // Reprocess output to recalculate line breaks with new font size
    if (typeof processOutput === 'function') {
      processOutput();
    }
    
    showAutoSaveIndicator();
  });



  $('#lineLengthInput').on('input', function() {
    const value = parseInt($(this).val()) || CONFIG.LINE_LENGTH_DEFAULT;
    // Remove line length limitations - allow any positive value
    if (value < CONFIG.LINE_LENGTH_MIN) $(this).val(CONFIG.LINE_LENGTH_MIN);
    
    try {
      localStorage.setItem('chatlogLineLength', $(this).val());
    } catch (e) {
      console.warn('Could not save line length to localStorage:', e);
    }
    if (typeof processOutput === 'function') {
      processOutput();
    }
    showAutoSaveIndicator();
  });

  $('#characterNameInput').on('input', function() {
    try {
      localStorage.setItem('chatlogCharacterName', $(this).val());
    } catch (e) {
      console.warn('Could not save character name to localStorage:', e);
    }
    if (typeof applyFilter === 'function') {
      applyFilter();
    }
    showAutoSaveIndicator();
  });

  $('#chatlogInput').on('input', function() {
    const text = $(this).val().trim();
    
    // Show subtle processing indicator for large inputs
    if (text.length > 1000) {
      $('#output').addClass('processing');
      setTimeout(() => {
        $('#output').removeClass('processing');
      }, 100);
    }
  });

  $(document).on('chatlogProcessed', function(event, text) {

  });

  $("#downloadOutputTransparent").click(downloadOutputImage);
  $("#toggleBackground").click(toggleBackground);
  
  // Error report button - Auto-sends to Discord/Email
  $("#copyErrorReport").click(function() {
    if (window.ErrorLogger) {
      window.ErrorLogger.sendReport();
    } else {
      alert('Error logger not loaded. Please refresh the page and try again.');
    }
  });

  const textarea = document.querySelector('.textarea-input');
  textarea.addEventListener('input', autoResizeTextarea);

  document.addEventListener('keydown', handleKeyboardShortcuts);

  if (textarea.value) {
    autoResizeTextarea.call(textarea);
  }

  $('#censorCharButton').click(function() {
    copyToClipboard('÷', this);
  });

  // Hapus hover .button lama, karena kita pakai style baru
  /*
  $('.button').hover(
    function() { $(this).css('transform', 'translateY(-2px)'); },
    function() { $(this).css('transform', 'translateY(0)'); }
  );
  */

  $(document).on('click', function(e) {
    if (!$(e.target).closest('#historyPanel, #chatlogInput').length) {
      // Ini bertentangan dengan listener di atas, biarkan listener
      // 'document.addEventListener('click', (e) => ...' yang menangani
    }
  });

  $(document).on('click', '.history-item', function() {
    const index = $(this).data('index');
    const history = loadHistory();
    if (history[index]) {
      $('#chatlogInput').val(history[index]).trigger('input');
      toggleHistoryPanel(); // Tutup panel setelah memilih
    }
  });

  $('.history-header').append(
    $('<button class="clear-history-btn" onclick="clearHistory()" aria-label="Clear all history">Clear All</button>')
  );

  // Hapus click-away listener untuk changelog panel (sekarang ditangani di index.html)
  
  // HAPUS FUNGSI "Buy Me a Coffee" Nudge
  // (Fungsi initBmcNudge() dihapus dari sini)
});


/* --- PEROMBAKAN BARU: LOGIKA UPLOAD, ZOOM, PAN --- */

$(document).ready(function() {

    const imageUploader = document.getElementById('imageUploader');
    const uploadTrigger = document.getElementById('uploadTrigger');
    const imageContainer = document.getElementById('imageOutputContainer');
    const zoomSlider = document.getElementById('zoomSlider');
    const textPositionToggle = $('#textPositionToggle');
    const outputDiv = $('#output');

    // --- 1. Logika Upload ---
    if (uploadTrigger) {
        uploadTrigger.addEventListener('click', () => {
            imageUploader.click();
        });
    }

    if (imageUploader) {
        imageUploader.addEventListener('change', (event) => {
            const file = event.target.files[0];
            if (file && file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    if (imageContainer) {
                        imageContainer.style.backgroundImage = `url(${e.target.result})`;
                        // Reset zoom dan posisi
                        zoomSlider.value = 100;
                        imageContainer.style.backgroundSize = '100%';
                        imageContainer.style.backgroundPosition = '50% 50%'; 
                        imageContainer.dataset.zoom = '100';
                        imageContainer.dataset.bgPosX = '50';
                        imageContainer.dataset.bgPosY = '50';
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // --- 2. Logika Zoom ---
    if (zoomSlider) {
        zoomSlider.addEventListener('input', (e) => {
            const zoomValue = e.target.value;
            imageContainer.style.backgroundSize = `${zoomValue}%`;
            imageContainer.dataset.zoom = zoomValue;
        });
    }
    
    // --- 3. Logika Drag/Pan Background Image ---
    if (imageContainer) {
        let isDragging = false;
        let startX, startY;
        let startBgPosX, startBgPosY;

        imageContainer.addEventListener('mousedown', (e) => {
            // Hanya drag dengan klik kiri
            if (e.button !== 0) return;
            
            // Cek apakah target adalah #output atau elemen di dalamnya (agar seleksi teks tetap bisa)
            if (e.target.id === 'output' || $(e.target).closest('#output').length > 0) {
              return;
            }

            e.preventDefault();
            isDragging = true;
            imageContainer.style.cursor = 'grabbing';
            startX = e.clientX;
            startY = e.clientY;

            // Baca posisi background saat ini
            let bgPos = window.getComputedStyle(imageContainer).backgroundPosition.split(' ');
            startBgPosX = parseFloat(bgPos[0]); // Ini akan dalam % or px
            startBgPosY = parseFloat(bgPos[1]);
            
            // Simpan unitnya
            imageContainer.dataset.unitX = bgPos[0].replace(/[\d\.-]/g, '');
            imageContainer.dataset.unitY = bgPos[1].replace(/[\d\.-]/g, '');
        });

        imageContainer.addEventListener('mousemove', (e) => {
            if (isDragging) {
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;

                // Kalkulasi posisi baru. Ini harus dalam PIXEL.
                // Jika unit awal adalah %, kita harus konversi dulu
                // Mari kita paksa simpan dalam pixel
                
                let currentPosX = parseFloat(imageContainer.dataset.bgPosXPx || startBgPosX);
                let currentPosY = parseFloat(imageContainer.dataset.bgPosYPx || startBgPosY);

                // Jika unit awal adalah %, konversi ke pixel
                if(imageContainer.dataset.unitX === '%') {
                    currentPosX = (imageContainer.clientWidth * currentPosX / 100);
                }
                 if(imageContainer.dataset.unitY === '%') {
                    currentPosY = (imageContainer.clientHeight * currentPosY / 100);
                }

                let newBgPosX = currentPosX + dx;
                let newBgPosY = currentPosY + dy;

                imageContainer.style.backgroundPosition = `${newBgPosX}px ${newBgPosY}px`;
                
                // Simpan nilai terakhir (sementara) untuk 'mouseup'
                imageContainer.dataset.lastBgPosXPx = newBgPosX;
                imageContainer.dataset.lastBgPosYPx = newBgPosY;
            }
        });

        const stopDragging = (e) => {
            if (isDragging) {
                isDragging = false;
                imageContainer.style.cursor = 'grab';
                // Simpan posisi final dalam pixel
                if (imageContainer.dataset.lastBgPosXPx !== undefined) {
                  imageContainer.dataset.bgPosXPx = imageContainer.dataset.lastBgPosXPx;
                  imageContainer.dataset.bgPosYPx = imageContainer.dataset.lastBgPosYPx;
                }
            }
        };

        imageContainer.addEventListener('mouseup', stopDragging);
        imageContainer.addEventListener('mouseleave', stopDragging);
    }


    // --- 4. Logika Kontrol Posisi Teks ---
    if (textPositionToggle.length) {
        textPositionToggle.on('click', function() {
            if (outputDiv.hasClass('text-pos-bottom')) {
                outputDiv.removeClass('text-pos-bottom').addClass('text-pos-top');
                $(this).html('<i class="fas fa-align-justify"></i> Pos: Atas');
            } else {
                outputDiv.removeClass('text-pos-top').addClass('text-pos-bottom');
                $(this).html('<i class="fas fa-align-justify"></i> Pos: Bawah');
            }
        });
    }

});

/* --- AKHIR PEROMBAKAN --- */
// File ini menggantikan bagian akhir app.js (bagian PEROMBAKAN BARU)
// Tambahkan di akhir file app.js yang sudah ada

/* --- PEROMBAKAN MOBILE: UPLOAD, ZOOM, PAN (FULLY FIXED) --- */

$(document).ready(function() {

    const imageUploader = document.getElementById('imageUploader');
    const uploadTrigger = document.getElementById('uploadTrigger');
    const imageContainer = document.getElementById('imageOutputContainer');
    const zoomSlider = document.getElementById('zoomSlider');
    const textPositionToggle = $('#textPositionToggle');
    const outputDiv = $('#output');

    // --- FORCE LOCK LINE LENGTH TO 77 (SAMA UNTUK DESKTOP & MOBILE) ---
    function forceLockLineLength() {
        const LOCKED_LINE_LENGTH = 77; // Nilai standar yang pas untuk 800px
        $('#lineLengthInput').val(LOCKED_LINE_LENGTH);
        
        // Save ke localStorage
        try {
            localStorage.setItem('chatlogLineLength', LOCKED_LINE_LENGTH.toString());
        } catch (e) {
            console.warn('Could not save line length:', e);
        }
        
        // Trigger reprocess
        if (typeof processOutput === 'function') {
            processOutput();
        }
        
        console.log(`🔒 Line length LOCKED to: ${LOCKED_LINE_LENGTH} chars`);
    }

    // --- 1. Logika Upload ---
    if (uploadTrigger) {
        uploadTrigger.addEventListener('click', () => {
            imageUploader.click();
        });
    }

    if (imageUploader) {
        imageUploader.addEventListener('change', (event) => {
            const file = event.target.files[0];
            if (file && file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (e) => {
                    if (imageContainer) {
                        imageContainer.style.backgroundImage = `url(${e.target.result})`;
                        // Reset zoom dan posisi ke CENTER (50% 50%)
                        zoomSlider.value = 100;
                        imageContainer.style.backgroundSize = '100%';
                        imageContainer.style.backgroundPosition = '50% 50%'; 
                        imageContainer.dataset.zoom = '100';
                        imageContainer.dataset.bgPosXPercent = '50';
                        imageContainer.dataset.bgPosYPercent = '50';
                        
                        // Force lock line length setelah upload
                        setTimeout(forceLockLineLength, 100);
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // --- 2. Logika Zoom ---
    if (zoomSlider) {
        zoomSlider.addEventListener('input', (e) => {
            const zoomValue = e.target.value;
            imageContainer.style.backgroundSize = `${zoomValue}%`;
            imageContainer.dataset.zoom = zoomValue;
        });
    }
    
    // --- 3. Logika Drag/Pan Background Image (INVERTED FIXED) ---
    if (imageContainer) {
        let isDragging = false;
        let startX, startY;
        let startBgPosXPercent, startBgPosYPercent;

        // MOUSE EVENTS (Desktop)
        imageContainer.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target.id === 'output' || $(e.target).closest('#output').length > 0) {
                return;
            }

            e.preventDefault();
            isDragging = true;
            imageContainer.style.cursor = 'grabbing';
            startX = e.clientX;
            startY = e.clientY;

            startBgPosXPercent = parseFloat(imageContainer.dataset.bgPosXPercent || '50');
            startBgPosYPercent = parseFloat(imageContainer.dataset.bgPosYPercent || '50');
        });

        imageContainer.addEventListener('mousemove', (e) => {
            if (isDragging) {
                const containerWidth = imageContainer.clientWidth;
                const containerHeight = imageContainer.clientHeight;
                
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;

                // INVERTED: Kalikan dengan -1 agar arah benar
                const dxPercent = -(dx / containerWidth) * 100;
                const dyPercent = -(dy / containerHeight) * 100;

                let newBgPosXPercent = startBgPosXPercent + dxPercent;
                let newBgPosYPercent = startBgPosYPercent + dyPercent;

                // Batasi range
                newBgPosXPercent = Math.max(-50, Math.min(150, newBgPosXPercent));
                newBgPosYPercent = Math.max(-50, Math.min(150, newBgPosYPercent));

                imageContainer.style.backgroundPosition = `${newBgPosXPercent}% ${newBgPosYPercent}%`;
                imageContainer.dataset.bgPosXPercent = newBgPosXPercent;
                imageContainer.dataset.bgPosYPercent = newBgPosYPercent;
            }
        });

        const stopDragging = (e) => {
            if (isDragging) {
                isDragging = false;
                imageContainer.style.cursor = 'grab';
            }
        };

        imageContainer.addEventListener('mouseup', stopDragging);
        imageContainer.addEventListener('mouseleave', stopDragging);

        // TOUCH EVENTS (Mobile/Android) - SAMA DENGAN MOUSE, INVERTED
        let isTouching = false;
        let touchStartX, touchStartY;
        let touchStartBgPosXPercent, touchStartBgPosYPercent;

        imageContainer.addEventListener('touchstart', (e) => {
            if (e.target.id === 'output' || $(e.target).closest('#output').length > 0) {
                return;
            }

            if (e.touches.length === 1) {
                e.preventDefault();
                isTouching = true;
                
                const touch = e.touches[0];
                touchStartX = touch.clientX;
                touchStartY = touch.clientY;

                touchStartBgPosXPercent = parseFloat(imageContainer.dataset.bgPosXPercent || '50');
                touchStartBgPosYPercent = parseFloat(imageContainer.dataset.bgPosYPercent || '50');
            }
        }, { passive: false });

        imageContainer.addEventListener('touchmove', (e) => {
            if (isTouching && e.touches.length === 1) {
                e.preventDefault();
                
                const touch = e.touches[0];
                const containerWidth = imageContainer.clientWidth;
                const containerHeight = imageContainer.clientHeight;
                
                const dx = touch.clientX - touchStartX;
                const dy = touch.clientY - touchStartY;

                // INVERTED: Kalikan dengan -1
                const dxPercent = -(dx / containerWidth) * 100;
                const dyPercent = -(dy / containerHeight) * 100;

                let newBgPosXPercent = touchStartBgPosXPercent + dxPercent;
                let newBgPosYPercent = touchStartBgPosYPercent + dyPercent;

                newBgPosXPercent = Math.max(-50, Math.min(150, newBgPosXPercent));
                newBgPosYPercent = Math.max(-50, Math.min(150, newBgPosYPercent));

                imageContainer.style.backgroundPosition = `${newBgPosXPercent}% ${newBgPosYPercent}%`;
                imageContainer.dataset.bgPosXPercent = newBgPosXPercent;
                imageContainer.dataset.bgPosYPercent = newBgPosYPercent;
            }
        }, { passive: false });

        const stopTouching = (e) => {
            if (isTouching) {
                isTouching = false;
            }
        };

        imageContainer.addEventListener('touchend', stopTouching);
        imageContainer.addEventListener('touchcancel', stopTouching);
    }

    // --- 4. Logika Kontrol Posisi Teks (FULLY FIXED) ---
    if (textPositionToggle.length && outputDiv.length) {
        // Set initial state - DEFAULT BAWAH
        outputDiv.removeClass('text-pos-top').addClass('text-pos-bottom');
        outputDiv.css({
            'top': 'auto',
            'bottom': '0'
        });
        textPositionToggle.html('<i class="fas fa-align-justify"></i> Pos: Bawah');
        
        textPositionToggle.off('click').on('click', function() {
            if (outputDiv.hasClass('text-pos-bottom')) {
                // Pindah ke ATAS
                outputDiv.removeClass('text-pos-bottom').addClass('text-pos-top');
                outputDiv.css({
                    'top': '0',
                    'bottom': 'auto'
                });
                $(this).html('<i class="fas fa-align-justify"></i> Pos: Atas');
                console.log('✅ Text position: TOP');
            } else {
                // Pindah ke BAWAH
                outputDiv.removeClass('text-pos-top').addClass('text-pos-bottom');
                outputDiv.css({
                    'top': 'auto',
                    'bottom': '0'
                });
                $(this).html('<i class="fas fa-align-justify"></i> Pos: Bawah');
                console.log('✅ Text position: BOTTOM');
            }
        });
    }

    // --- 5. Disable Auto Adjust on Resize (LOCKED LINE LENGTH) ---
    // Tidak ada auto adjust lagi, line length selalu 77

    // --- 6. Override Font Size Change to Lock Line Length ---
    $('#font-label').off('input.linelock').on('input.linelock', function() {
        // Tetap update font size seperti biasa
        updateFontSize();
        // Tapi force lock line length
        setTimeout(forceLockLineLength, 50);
    });

    // --- 7. Disable Line Length Input Manual Change ---
    $('#lineLengthInput').off('input.linelock').on('input.linelock', function() {
        // Force kembali ke 77
        forceLockLineLength();
    });

    // --- 8. Initial Force Lock ---
    setTimeout(forceLockLineLength, 300);

});

// --- OVERRIDE FUNGSI DOWNLOAD UNTUK FIX CROP 800x600 ---
function downloadOutputImage() {
    let hadColoringMode = false;
    try {
        if (window.ColorPalette && typeof window.ColorPalette.clearSelections === 'function') {
            window.ColorPalette.clearSelections();
        } else {
            document.querySelectorAll('.selected-for-coloring').forEach(el => el.classList.remove('selected-for-coloring'));
        }
        const $out = $("#output");
        hadColoringMode = $out.hasClass('coloring-mode');
        if (hadColoringMode) {
            $out.removeClass('coloring-mode');
        }
    } catch (e) {
        // Non-fatal
    }

    setTimeout(() => {
        const text = $('#chatlogInput').val().trim();
        if (text) {
            saveToHistory(text);
            refreshHistoryPanel();
        }

        const outputContainer = $("#imageOutputContainer");
        
        // Jika tidak ada background image, download #output seperti biasa
        if (!outputContainer.css('background-image') || outputContainer.css('background-image') === 'none') {
            console.warn("Tidak ada background image, men-download #output saja.");
            downloadElementAsImage($("#output"), hadColoringMode, false);
            return;
        }

        // Jika ada background image, download container dengan FORCED 800x600
        console.log("Background image terdeteksi, men-download container 800x600.");
        downloadContainerAsFixedSize(outputContainer, hadColoringMode);

    }, 0);
}

// FUNGSI BARU: Download container dengan ukuran FIXED 800x600
function downloadContainerAsFixedSize($container, hadColoringMode) {
    showLoadingIndicator();
    
    const containerNode = $container[0];
    const FIXED_WIDTH = 800;
    const FIXED_HEIGHT = 600;

    // Clone container untuk rendering terpisah
    const clonedContainer = containerNode.cloneNode(true);
    clonedContainer.style.width = `${FIXED_WIDTH}px`;
    clonedContainer.style.height = `${FIXED_HEIGHT}px`;
    clonedContainer.style.position = 'absolute';
    clonedContainer.style.left = '-9999px';
    clonedContainer.style.top = '0';
    
    // Pastikan #output di clone juga punya posisi yang benar
    const clonedOutput = clonedContainer.querySelector('#output');
    if (clonedOutput) {
        const originalOutput = containerNode.querySelector('#output');
        // Copy positioning dengan CSS langsung
        if (originalOutput.classList.contains('text-pos-top')) {
            clonedOutput.style.top = '0';
            clonedOutput.style.bottom = 'auto';
        } else {
            clonedOutput.style.bottom = '0';
            clonedOutput.style.top = 'auto';
        }
    }
    
    document.body.appendChild(clonedContainer);

    const domtoimageOptions = {
        width: FIXED_WIDTH,
        height: FIXED_HEIGHT,
        style: {
            width: `${FIXED_WIDTH}px`,
            height: `${FIXED_HEIGHT}px`,
        },
        filter: function(node) {
            if (node.tagName === 'LINK' && node.href && 
                (node.href.includes('cdnjs.cloudflare.com') || 
                 node.href.includes('fonts.googleapis.com'))) {
                return false;
            }
            if (node.classList && node.classList.contains('selected-for-coloring')) return false;
            return true;
        }
    };

    if (typeof domtoimage === 'undefined') {
        console.error('domtoimage library not loaded');
        alert('Image generation library not available. Please refresh the page and try again.');
        document.body.removeChild(clonedContainer);
        hideLoadingIndicator();
        if (hadColoringMode) $("#output").addClass('coloring-mode');
        return;
    }

    domtoimage.toBlob(clonedContainer, domtoimageOptions).then(function(blob) {
        document.body.removeChild(clonedContainer);
        
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = URL.createObjectURL(blob);

        img.onload = function() {
            const canvas = document.createElement("canvas");
            canvas.width = FIXED_WIDTH;
            canvas.height = FIXED_HEIGHT;
            
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, FIXED_WIDTH, FIXED_HEIGHT);

            canvas.toBlob(function(finalBlob) {
                window.saveAs(finalBlob, generateFilename());
                hideLoadingIndicator();
                if (hadColoringMode) $("#output").addClass('coloring-mode');
            });
        };

        img.onerror = function() {
            console.error("Error loading generated image");
            alert("There was an error processing the generated image. Please try again.");
            hideLoadingIndicator();
            if (hadColoringMode) $("#output").addClass('coloring-mode');
        };
    }).catch(function(error) {
        console.error("Error generating image:", error);
        if (document.body.contains(clonedContainer)) {
            document.body.removeChild(clonedContainer);
        }
        handleImageGenerationError(error, hadColoringMode);
    });
}

// FUNGSI ORIGINAL: Download #output saja (untuk tanpa background)
function downloadElementAsImage($element, hadColoringMode, isContainerDownload = false) {
    showLoadingIndicator();
    
    const elementNode = $element[0];
    let height = elementNode.scrollHeight;
    let width = $element.width();
    
    const originalPadding = $element.css('padding-bottom');
    $element.css('padding-bottom', '100px');

    const domtoimageOptions = {
        width: width,
        height: height,
        style: {
            transform: 'scale(1)',
            transformOrigin: "top left",
        },
        filter: function(node) {
            if (node.tagName === 'LINK' && node.href && 
                (node.href.includes('cdnjs.cloudflare.com') || 
                 node.href.includes('fonts.googleapis.com'))) {
                return false;
            }
            if (node.classList && node.classList.contains('selected-for-coloring')) return false;
            return true;
        }
    };

    if (typeof domtoimage === 'undefined') {
        console.error('domtoimage library not loaded');
        alert('Image generation library not available. Please refresh the page and try again.');
        hideLoadingIndicator();
        if (hadColoringMode) $("#output").addClass('coloring-mode');
        return;
    }
    
    domtoimage.toBlob(elementNode, domtoimageOptions).then(function(blob) {
        $element.css('padding-bottom', originalPadding);
        
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = URL.createObjectURL(blob);

        img.onload = function() {
            const canvas = document.createElement("canvas");
            canvas.width = img.width;
            canvas.height = img.height;

            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);

            const canvasToSave = trimCanvas(canvas);
            
            canvasToSave.toBlob(function(finalBlob) {
                window.saveAs(finalBlob, generateFilename());
                hideLoadingIndicator();
                if (hadColoringMode) $("#output").addClass('coloring-mode');
            });
        };

        img.onerror = function() {
            console.error("Error loading generated image");
            alert("There was an error processing the generated image. Please try again.");
            hideLoadingIndicator();
            if (hadColoringMode) $("#output").addClass('coloring-mode');
        };
    }).catch(function(error) {
        console.error("Error generating image:", error);
        $element.css('padding-bottom', originalPadding);
        handleImageGenerationError(error, hadColoringMode);
    });
}

/* --- AKHIR PEROMBAKAN MOBILE --- */