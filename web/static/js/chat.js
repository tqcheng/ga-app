(function () {
  'use strict';

  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const sendBtn = document.getElementById('send-btn');
  const llmSelect = document.getElementById('llm-select');
  const serviceList = document.getElementById('service-list');
  const idleTimer = document.getElementById('idle-timer');
  const autonomousToggle = document.getElementById('autonomous-toggle');

  let lastInteraction = Date.now();
  let isStreaming = false;
  let isComposing = false;

  let acDropdown = null;
  let acItems = [];
  let acIndex = -1;
  let acQuery = '';
  let acStartPos = -1;
  let acTimer = null;

  const STORAGE_KEY = 'ga_web_messages';
  const AUTONOMOUS_KEY = 'ga_web_autonomous';

  // Restore autonomous mode from localStorage (default: on)
  if (localStorage.getItem(AUTONOMOUS_KEY) === null) {
    autonomousToggle.checked = true;
  } else {
    autonomousToggle.checked = localStorage.getItem(AUTONOMOUS_KEY) === 'true';
  }
  autonomousToggle.addEventListener('change', function () {
    localStorage.setItem(AUTONOMOUS_KEY, autonomousToggle.checked);
  });

  function loadMessages() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function saveMessages(msgs) {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(msgs));
    } catch (e) {}
  }

  let messages = loadMessages();

  function restoreMessages() {
    chatMessages.innerHTML = '';
    messages.forEach(function (msg) {
      appendMessageElement(msg);
    });
    scrollToBottom();
  }

  function appendMessageElement(msg) {
    var el = document.createElement('div');
    el.className = 'message ' + (msg.role || 'assistant');

    if (msg.html) {
      el.innerHTML = msg.html;
    } else if (msg.folded) {
      var details = document.createElement('details');
      details.className = 'fold-panel';
      details.innerHTML = '<summary>' + escapeHtml(msg.summary || 'Turn') + '</summary>' +
        '<div class="fold-content">' + renderMarkdown(msg.content || '') + '</div>';
      el.appendChild(details);
    } else {
      el.innerHTML = renderMarkdown(msg.content || '');
    }

    chatMessages.appendChild(el);
  }

  function escapeHtml(text) {
    var d = document.createElement('div');
    d.textContent = text;
    return d.innerHTML;
  }

  function renderMarkdown(text) {
    if (!text) return '';
    var html = escapeHtml(text);
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>');
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');
    html = html.replace(/\n/g, '<br>');
    return html;
  }

  function addMessage(role, content, html) {
    var msg = { role: role, content: content, html: html };
    messages.push(msg);
    saveMessages(messages);
    appendMessageElement(msg);
    scrollToBottom();
    return msg;
  }

  function _lastAssistantMsg() {
    for (var i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i];
    }
    return null;
  }

  function _lastAssistantEl() {
    var els = chatMessages.querySelectorAll('.message.assistant');
    return els.length ? els[els.length - 1] : null;
  }

  function appendChunk(chunk) {
    var last = _lastAssistantMsg();
    if (!last) return;
    last.content += chunk;
    saveMessages(messages);
    var el = _lastAssistantEl();
    if (el) {
      // remove cursor, append chunk html, re-add cursor
      el.innerHTML = el.innerHTML.replace('<span class="cursor-blink">|</span>', '');
      el.innerHTML += renderMarkdown(chunk) + '<span class="cursor-blink">|</span>';
    }
    scrollToBottom();
  }

  function finalizeLastAssistant(content) {
    var last = _lastAssistantMsg();
    if (!last) return;

    var turnPattern = /\*\*LLM Running \(Turn (\d+).*?\*\*/g;
    var turns = [];
    var match;
    while ((match = turnPattern.exec(content)) !== null) {
      turns.push({ turn: match[1], index: match.index, text: match[0] });
    }

    if (turns.length > 1) {
      var segments = [];
      for (var i = 0; i < turns.length; i++) {
        var start = turns[i].index;
        var end = i + 1 < turns.length ? turns[i + 1].index : content.length;
        var segContent = content.substring(start, end).trim();
        segments.push({ summary: turns[i].text.replace(/\*\*/g, '').trim(), content: segContent });
      }

      chatMessages.innerHTML = '';
      var msgs = [];
      for (var j = 0; j < messages.length - 1; j++) {
        msgs.push(messages[j]);
      }
      var lastTurnIdx = segments.length - 1;
      for (var k = 0; k < segments.length; k++) {
        if (k === lastTurnIdx) {
          msgs.push({ role: 'assistant', content: segments[k].content, folded: false });
        } else {
          msgs.push({ role: 'assistant', content: segments[k].content, folded: true, summary: segments[k].summary });
        }
      }
      messages = msgs;
      saveMessages(messages);
      chatMessages.innerHTML = '';
      messages.forEach(function (m) { appendMessageElement(m); });
    } else {
      last.content = content;
      last.html = null;
      last.folded = false;
      saveMessages(messages);
      var el = _lastAssistantEl();
      if (el) {
        el.innerHTML = renderMarkdown(content);
      }
    }
    scrollToBottom();
  }

  function scrollToBottom() {
    var el = chatMessages;
    var threshold = 80;
    var atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
    if (atBottom || isStreaming) {
      el.scrollTop = el.scrollHeight;
    }
  }

  function sendMessage() {
    var prompt = chatInput.value.trim();
    if (!prompt || isStreaming) return;
    isStreaming = true;
    sendBtn.disabled = true;
    chatInput.value = '';
    autoResizeTextarea();
    lastInteraction = Date.now();

    addMessage('user', prompt, null);

    var encoded = encodeURIComponent(prompt);
    var es = new EventSource('/stream?prompt=' + encoded);
    var currentContent = '';
    var gotResponse = false;

    es.addEventListener('next', function (e) {
      var data = JSON.parse(e.data);
      if (data.type === 'next') {
        var chunk = data.content;
        if (!gotResponse) {
          addMessage('assistant', chunk, null);
          var el = _lastAssistantEl();
          if (el) el.innerHTML = renderMarkdown(chunk) + '<span class="cursor-blink">|</span>';
          gotResponse = true;
        } else {
          appendChunk(chunk);
        }
        currentContent += chunk;
      }
    });

    es.addEventListener('done', function (e) {
      var data = JSON.parse(e.data);
      if (data.type === 'command') {
        addMessage('system', data.content, null);
        loadLLMs();
      } else if (data.type === 'done') {
        currentContent = data.content;
        if (!gotResponse) {
          addMessage('assistant', currentContent, null);
        } else {
          finalizeLastAssistant(currentContent);
        }
      }
      es.close();
      isStreaming = false;
      sendBtn.disabled = false;
      chatInput.focus();
    });

    es.addEventListener('error', function (e) {
      try {
        var data = JSON.parse(e.data);
        addMessage('system', 'Error: ' + (data.message || 'Connection error'), null);
      } catch (err) {
        if (!gotResponse) {
          addMessage('system', 'Connection error - please try again', null);
        }
      }
      es.close();
      isStreaming = false;
      sendBtn.disabled = false;
    });

    es.onerror = function () {
      if (!gotResponse) {
        es.close();
        isStreaming = false;
        sendBtn.disabled = false;
      }
    };
  }

  function handleKeydown(e) {
    if (acDropdown && acItems.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        acIndex = (acIndex + 1) % acItems.length;
        updateAcHighlight();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        acIndex = (acIndex - 1 + acItems.length) % acItems.length;
        updateAcHighlight();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (acIndex >= 0) confirmAcItem(acItems[acIndex]);
        return;
      }
      if (e.key === 'Escape') {
        closeAc();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      if (isComposing) return;
      e.preventDefault();
      sendMessage();
    }
  }

  function autoResizeTextarea() {
    chatInput.style.height = 'auto';
    var lineHeight = 22;
    var maxHeight = lineHeight * 4;
    var newHeight = Math.min(chatInput.scrollHeight, maxHeight);
    chatInput.style.height = newHeight + 'px';
  }

  // IME support
  chatInput.addEventListener('compositionstart', function () {
    isComposing = true;
  });
  chatInput.addEventListener('compositionend', function () {
    isComposing = false;
  });
  chatInput.addEventListener('input', function () {
    autoResizeTextarea();
    lastInteraction = Date.now();
  });

  chatInput.addEventListener('keyup', function (e) {
    if (e.key === '@' || acDropdown) checkAutocomplete();
  });

  // Clipboard detection
  chatInput.addEventListener('paste', function (e) {
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') {
        e.preventDefault();
        var prefix = items[i].type.indexOf('image/') === 0 ? 'image in clipboard, ' : 'file in clipboard, ';
        chatInput.value += prefix;
        autoResizeTextarea();
        return;
      }
    }
  });

  // Interaction tracking
  ['input', 'click', 'keydown', 'scroll'].forEach(function (evt) {
    document.addEventListener(evt, function () {
      lastInteraction = Date.now();
    });
  });

  // Idle monitor
  setInterval(function () {
    var idle = Math.floor((Date.now() - lastInteraction) / 1000);
    idleTimer.textContent = 'Idle: ' + idle + 's';

    if (idle > 1800 && !document.hidden && autonomousToggle.checked && !isStreaming) {
      chatInput.value = '[AUTO]\uD83E\uDD16 \u7528\u6237\u5df2\u7ecf\u79bb\u5f00\u8d85\u8fc730\u5206\u949f\uff0c\u4f5c\u4e3a\u81ea\u4e3b\u667a\u80fd\u4f53\uff0c\u8bf7\u9605\u8bfb\u81ea\u52a8\u5316sop\uff0c\u6267\u884c\u81ea\u52a8\u4efb\u52a1\u3002';
      sendMessage();
      lastInteraction = Date.now();
    }
  }, 5000);

  // Service status polling
  function updateServices() {
    fetch('/api/services')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        serviceList.innerHTML = '';
        var names = ['feishu', 'tg', 'qq', 'wecom', 'dingtalk', 'wechat', 'discord', 'scheduler'];
        names.forEach(function (name) {
          var svc = data[name] || { running: false };
          var card = document.createElement('div');
          card.className = 'service-card';

          var info = document.createElement('div');
          info.className = 'service-info';

          var dot = document.createElement('span');
          dot.className = 'status-dot ' + (svc.running ? 'running' : 'stopped');
          info.appendChild(dot);

          var label = document.createElement('span');
          label.className = 'service-name';
          label.textContent = name;
          info.appendChild(label);

          card.appendChild(info);

          var btn = document.createElement('button');
          btn.className = 'service-btn';
          if (svc.running) {
            btn.textContent = 'Stop';
            btn.onclick = function () { stopService(name); };
          } else {
            btn.textContent = 'Start';
            btn.onclick = function () { startService(name); };
          }
          card.appendChild(btn);

          serviceList.appendChild(card);
        });
      });
  }

  function startService(name) {
    fetch('/api/services/' + name + '/start', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function () { updateServices(); });
  }

  function stopService(name) {
    fetch('/api/services/' + name + '/stop', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function () { updateServices(); });
  }

  setInterval(updateServices, 5000);

  // LLM list
  function loadLLMs() {
    fetch('/api/llms')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        llmSelect.innerHTML = '';
        data.forEach(function (llm) {
          var opt = document.createElement('option');
          opt.value = llm.index;
          opt.textContent = llm.name;
          if (llm.active) {
            opt.selected = true;
            opt.textContent += ' (active)';
          }
          llmSelect.appendChild(opt);
        });
      });
  }

  window.switchLLM = function (index) {
    fetch('/api/llm/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ index: parseInt(index) })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.success) {
          loadLLMs();
          loadSessionParams();
        }
      });
  };

  window.abort = function () {
    fetch('/api/abort', { method: 'POST' })
      .then(function () {
        isStreaming = false;
        sendBtn.disabled = false;
      });
  };

  window.newChat = function () {
    fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cmd: '/new' })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        messages = [];
        saveMessages(messages);
        chatMessages.innerHTML = '';
        addMessage('system', data.result, null);
        if (document.getElementById('continue-panel').classList.contains('open')) {
          loadContinueSessions();
        }
      });
  };

  window.startPet = function () {
    fetch('/api/pet', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        addMessage('system', data.message || 'Desktop pet started', null);
      });
  };

  window.reinjectTools = function () {
    fetch('/api/tool/reinject', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        addMessage('system', data.message, null);
      });
  };

  window.loadSessionParams = function () {
    fetch('/api/session')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var map = {
          temperature: 'param-temperature',
          max_tokens: 'param-max_tokens',
          thinking_type: 'param-thinking_type',
          reasoning_effort: 'param-reasoning_effort',
          extra_sys_prompt: 'param-extra_sys_prompt'
        };
        for (var k in map) {
          var el = document.getElementById(map[k]);
          if (el && data[k] != null) el.value = data[k];
        }
      });
  };

  window.applySessionParams = function () {
    var fields = ['temperature', 'max_tokens', 'thinking_type', 'reasoning_effort', 'extra_sys_prompt'];
    var map = {
      temperature: 'param-temperature',
      max_tokens: 'param-max_tokens',
      thinking_type: 'param-thinking_type',
      reasoning_effort: 'param-reasoning_effort',
      extra_sys_prompt: 'param-extra_sys_prompt'
    };
    var pending = [];
    fields.forEach(function (key) {
      var el = document.getElementById(map[key]);
      if (!el) return;
      var val = el.value.trim();
      if (val === '') return;
      pending.push({ key: key, value: val });
    });
    if (!pending.length) return;
    var done = 0;
    pending.forEach(function (p) {
      fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p)
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          done++;
          if (data.success) {
            addMessage('system', p.key + ' = ' + JSON.stringify(p.value), null);
          }
        });
    });
  };

  function checkAgentStatus() {
    fetch('/api/status')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var warn = document.getElementById('config-warning');
        if (warn) {
          warn.style.display = data.configured ? 'none' : 'block';
        }
      });
  }

  var _confirmIndex = -1;
  var _activePath = null;
  var _confirmAction = null;
  var _deletePath = null;

  window.toggleContinuePanel = function () {
    var panel = document.getElementById('continue-panel');
    if (!panel) return;
    if (panel.classList.contains('open')) {
      panel.classList.remove('open');
      document.body.classList.remove('panel-open');
    } else {
      panel.classList.add('open');
      document.body.classList.add('panel-open');
      loadContinueSessions();
    }
  };

  function loadContinueSessions() {
    var body = document.getElementById('continue-panel-body');
    if (!body) return;
    body.innerHTML = '<div class="continue-loading">Loading sessions...</div>';
    fetch('/api/continue/list')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var sessions = data.sessions || [];
        if (!sessions.length) {
          body.innerHTML = '<div class="continue-empty">No past sessions found.</div>';
          return;
        }
        var html = '';
        sessions.forEach(function (s) {
          var isActive = s.current || (s.path && s.path === _activePath);
          var cls = 'continue-session';
          if (isActive) cls += ' continue-session-current';
          var onclick = isActive ? '' : ' onclick="confirmRestore(' + s.index + ', this)"';
          var timeLabel = s.current ? 'current' : escapeHtml(s.time);
          html += '<div class="' + cls + '"' + onclick + '>' +
            '<div class="continue-session-time">' + timeLabel + ' · ' + s.n_rounds + ' rounds' +
            ' <span class="continue-session-delete" onclick="event.stopPropagation();deleteSession(\'' + s.path + '\')">&times;</span></div>' +
            '<div class="continue-session-preview">' + escapeHtml(s.preview) + '</div>' +
            '</div>';
        });
        body.innerHTML = html;
      })
      .catch(function () {
        body.innerHTML = '<div class="continue-empty">Failed to load sessions.</div>';
      });
  }

  window.confirmRestore = function (index, el) {
    _confirmIndex = index;
    _confirmAction = 'restore';
    var items = document.querySelectorAll('.continue-session');
    items.forEach(function (item) { item.classList.remove('continue-session-selected'); });
    if (el) el.classList.add('continue-session-selected');
    var overlay = document.getElementById('confirm-overlay');
    if (overlay) {
      overlay.querySelector('p').textContent = 'Restore this session? Current chat will be replaced.';
      document.getElementById('confirm-btn-ok').textContent = 'Restore';
      overlay.style.display = 'flex';
    }
  };

  window.closeConfirm = function () {
    var overlay = document.getElementById('confirm-overlay');
    if (overlay) overlay.style.display = 'none';
    _confirmIndex = -1;
    _deletePath = null;
    var items = document.querySelectorAll('.continue-session-selected');
    items.forEach(function (item) { item.classList.remove('continue-session-selected'); });
  };

  // ── Autocomplete for @-refs ─────────────────────────────────────────────
  function checkAutocomplete() {
    var val = chatInput.value;
    var pos = chatInput.selectionStart || 0;
    var before = val.substring(0, pos);
    var m = before.match(/@([^\s]*)$/);
    if (!m) {
      closeAc();
      return;
    }
    acQuery = m[1];
    acStartPos = before.lastIndexOf('@');
    if (acTimer) clearTimeout(acTimer);
    acTimer = setTimeout(function () {
      fetch('/api/files?q=' + encodeURIComponent(acQuery))
        .then(function (r) { return r.json(); })
        .then(function (data) {
          acItems = (data.files || []).filter(function (f) {
            return !f.name.startsWith('.') && f.name !== '__pycache__';
          });
          acIndex = acItems.length ? 0 : -1;
          renderAc();
        })
        .catch(function () {
          closeAc();
        });
    }, 150);
  }

  function renderAc() {
    closeAc();
    if (!acItems.length) return;
    var rect = chatInput.getBoundingClientRect();
    acDropdown = document.createElement('div');
    acDropdown.className = 'ac-dropdown';
    acDropdown.style.left = rect.left + 'px';
    acDropdown.style.top = (rect.top - 8) + 'px';
    acDropdown.style.width = Math.max(300, rect.width) + 'px';
    acItems.forEach(function (item, i) {
      var row = document.createElement('div');
      row.className = 'ac-item' + (i === acIndex ? ' ac-item-active' : '');
      row.textContent = (item.is_dir ? '📁 ' : '📄 ') + item.name;
      row.onmousedown = function (e) { e.preventDefault(); confirmAcItem(item); };
      acDropdown.appendChild(row);
    });
    document.body.appendChild(acDropdown);
    // position above textarea
    var dh = acDropdown.getBoundingClientRect().height;
    acDropdown.style.top = (rect.top - dh - 8) + 'px';
  }

  function updateAcHighlight() {
    if (!acDropdown) return;
    var rows = acDropdown.querySelectorAll('.ac-item');
    rows.forEach(function (r, i) {
      r.classList.toggle('ac-item-active', i === acIndex);
    });
    var active = rows[acIndex];
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function confirmAcItem(item) {
    var val = chatInput.value;
    var suffix = val.substring(chatInput.selectionStart || 0);
    var prefix = val.substring(0, acStartPos);
    var insert = '@' + item.path + (item.is_dir ? '' : ' ');
    chatInput.value = prefix + insert + suffix;
    chatInput.selectionStart = chatInput.selectionEnd = prefix.length + insert.length;
    autoResizeTextarea();
    closeAc();
    chatInput.focus();
  }

  function closeAc() {
    if (acDropdown) {
      acDropdown.remove();
      acDropdown = null;
    }
    acItems = [];
    acIndex = -1;
    acQuery = '';
    acStartPos = -1;
    if (acTimer) { clearTimeout(acTimer); acTimer = null; }
  }

  window.deleteSession = function (path) {
    if (!path) return;
    _confirmIndex = 0;
    _confirmAction = 'delete';
    _deletePath = path;
    var overlay = document.getElementById('confirm-overlay');
    if (overlay) {
      overlay.querySelector('p').textContent = 'Delete this session permanently?';
      document.getElementById('confirm-btn-ok').textContent = 'Delete';
      overlay.style.display = 'flex';
    }
  };

  window.doRestoreSession = function () {
    if (_confirmAction === 'delete' && _deletePath) {
      fetch('/api/continue/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: _deletePath })
      })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          closeConfirm();
          if (data.success) {
            if (_activePath === _deletePath) _activePath = null;
            loadContinueSessions();
          }
        });
      return;
    }
    if (_confirmIndex < 0) return;
    fetch('/api/continue/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ index: _confirmIndex })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        closeConfirm();
        if (data.success) {
          _activePath = data.path || null;
          messages = [];
          if (data.messages && data.messages.length) {
            data.messages.forEach(function (m) {
              if (m.role === 'assistant') {
                var turnPattern = /\*\*LLM Running \(Turn (\d+).*?\*\*/g;
                var turns = [];
                var match;
                while ((match = turnPattern.exec(m.content)) !== null) {
                  turns.push({ turn: match[1], index: match.index, text: match[0] });
                }
                if (turns.length > 1) {
                  for (var i = 0; i < turns.length; i++) {
                    var start = turns[i].index;
                    var end = i + 1 < turns.length ? turns[i + 1].index : m.content.length;
                    var seg = m.content.substring(start, end).trim();
                    if (i === turns.length - 1) {
                      messages.push({ role: 'assistant', content: seg, folded: false });
                    } else {
                      messages.push({ role: 'assistant', content: seg, folded: true, summary: turns[i].text.replace(/\*\*/g, '').trim() });
                    }
                  }
                } else {
                  messages.push({ role: m.role, content: m.content, html: null });
                }
              } else {
                messages.push({ role: m.role, content: m.content, html: null });
              }
            });
          }
          saveMessages(messages);
          chatMessages.innerHTML = '';
          messages.forEach(function (m) { appendMessageElement(m); });
          addMessage('system', data.message, null);
          loadLLMs();
          loadSessionParams();
          loadContinueSessions();
        }
      });
  };

  window.sendMessage = sendMessage;
  window.handleKeydown = handleKeydown;

  // Init
  restoreMessages();
  updateServices();
  loadLLMs();
  loadSessionParams();
  checkAgentStatus();
  setInterval(checkAgentStatus, 30000);
  toggleContinuePanel();
  chatInput.focus();

})();
