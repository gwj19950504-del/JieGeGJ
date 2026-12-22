(function () {
  'use strict';
  // 仅显式开启后保存成功复制的整单，不保存正在填写的表单、粘贴原文或图片。
  const consentKey = 'jiege-order-history-enabled-v1';
  const recordsKey = 'jiege-order-history-v1';
  const limit = 40;
  const node = id => document.getElementById(id);
  const panel = node('orderHistory');
  const enabled = node('saveOrderHistory');
  const search = node('orderSearch');
  const results = node('orderHistoryResults');
  const notice = node('orderHistoryStatus');
  const removeAll = node('clearOrderHistory');
  const problem = node('orderHistoryProblem');
  const normalize = value => value.toLowerCase().replace(/\s+/g, '');
  function entries() {
    const raw = localStorage.getItem(recordsKey);
    if (!raw) return [];
    const records = JSON.parse(raw);
    if (!Array.isArray(records) || !records.every(r => r && typeof r.text === 'string'
        && Number.isSafeInteger(r.time) && typeof r.category === 'string')) throw new Error('invalid records');
    return records;
  }
  function active() {
    try { return enabled.checked && localStorage.getItem(consentKey) === '1'; }
    catch { return false; }
  }
  function warn(message) {
    problem.textContent = message;
    problem.hidden = !message;
  }
  function make(tag, label, onClick) {
    const el = document.createElement(tag);
    el.textContent = label;
    if (onClick) {
      el.type = 'button';
      el.className = 'secondary';
      el.onclick = onClick;
    }
    return el;
  }
  function remove(record) {
    if (!window.confirm(record ? '删除这条本机开单记录？' : '清空本浏览器全部开单记录？正在填写的表单不会改变。')) return;
    try {
      if (!record) localStorage.removeItem(recordsKey);
      else {
        const kept = entries().filter(r => r.time !== record.time || r.text !== record.text);
        if (kept.length) localStorage.setItem(recordsKey, JSON.stringify(kept));
        else localStorage.removeItem(recordsKey);
      }
      warn('');
      refresh();
    } catch { warn('本机记录未能删除，请检查浏览器的存储权限。'); }
  }
  function refresh() {
    results.replaceChildren();
    if (!panel.open) return;
    try {
      const records = entries();
      const query = normalize(search.value);
      const hits = records.filter(r => normalize(r.text).includes(query));
      removeAll.disabled = !records.length;
      notice.textContent = !records.length ? '暂无本机记录。' : `找到 ${hits.length} 条，共 ${records.length} 条。`;
      for (const record of hits) {
        const box = make('details', '');
        const date = new Date(record.time).toLocaleString('zh-CN',{hour12:false});
        const summary = make('summary', date + ' · ' + record.text.slice(0, 50) + (record.text.length > 50 ? '…' : ''));
        const tools = make('div','');
        tools.className = 'history-actions';
        tools.append(make('button','载入旧单',()=>{
          window.OrderImportApp.loadSaved(record.text, record.category);
        }),make('button','删除此条',()=>remove(record)));
        box.append(summary,make('div',record.text),tools);
        results.append(box);
      }
    } catch {
      notice.textContent = '本机记录不可读取。未覆盖原记录。';
      removeAll.disabled = false;
    }
  }
  function sync() {
    try { enabled.checked = localStorage.getItem(consentKey) === '1'; }
    catch { enabled.checked = false; }
    refresh();
  }
  function save(text, category) {
    if (!active() || !text.trim()) return;
    try {
      if (text.length > 60000) throw new Error('too long');
      const records = entries().filter(r => r.text !== text);
      records.unshift({text,category,time:Date.now()});
      localStorage.setItem(recordsKey, JSON.stringify(records.slice(0,limit)));
      warn('');
      refresh();
    } catch { warn('开单复制成功，但未能保存到本机。请检查浏览器空间或存储权限。'); }
  }
  enabled.addEventListener('change', () => {
    try {
      if (enabled.checked) localStorage.setItem(consentKey,'1');
      else localStorage.removeItem(consentKey);
      warn('');
    } catch {
      enabled.checked = false;
      warn('浏览器不允许更改本机记录设置，本页已暂停保存。');
    }
    refresh();
  });
  panel.addEventListener('toggle',()=>{ if (!panel.open) search.value=''; refresh(); });
  search.addEventListener('input',refresh);
  removeAll.addEventListener('click',()=>remove(null));
  window.addEventListener('storage',event=>{if(!event.key || [consentKey,recordsKey].includes(event.key))sync();});
  window.addEventListener('pageshow', sync);
  sync();
  window.OrderHistory = { active, save };
})();
