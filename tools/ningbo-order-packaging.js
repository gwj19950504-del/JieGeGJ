(function (root) {
  'use strict';

  const CONFIRMED_LARGE_SPECS = new Set(['2400*1200', '2800*1200', '3000*1200', '2950*1160']);

  const CONFIRMED_NAMES = {
    洞石: new Set(['3d洞石', '3d新版洞石', '洞石', '新版洞石']),
    莱姆石: new Set(['3d莱姆石', '莱姆石3d', '莱姆石']),
    火烧面: new Set(['3d火烧面', '火烧面3d', '火烧面']),
    平板: new Set(['3d平板', '平板3d', '平板']),
    荔枝面: new Set(['3d荔枝面', '荔枝面3d', '荔枝面'])
  };

  function normalizeName(value) {
    return String(value || '').replace(/[\s\u3000]+/g, '').toLowerCase();
  }

  function normalizeSpec(value) {
    const normalized = String(value || '').replace(/毫米|mm/ig, '').replace(/[xX×＊]/g, '*').trim();
    const match = normalized.match(/^(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)(?:\s*\*\s*\d+(?:\.\d+)?)?$/);
    if (!match) return '';
    const values = match.slice(1, 3);
    const first = Number(values[0]);
    const second = Number(values[1]);
    if (!(first > 0 && second > 0)) return '';
    const dims = [first, second].sort((a, b) => b - a);
    return dims.map((item) => Number.isInteger(item) ? String(item) : String(item)).join('*');
  }

  function isFireBrickPrint(name, catalogNames) {
    const key = normalizeName(name);
    const directName = /^火烧面(?:[-－—]?砖纹(?:打印)?)$/.test(String(name || '').replace(/[\s\u3000]+/g, ''));
    return directName || catalogNames.some((catalogName) => {
      const catalogKey = normalizeName(catalogName);
      return catalogKey === key && /^火烧面[-－—]砖纹打印[-－—].+$/.test(String(catalogName || '').replace(/\s+/g, ''));
    });
  }

  function isFireBrickAlias(name) {
    return /^火烧面(?:[-－—]?砖纹(?:打印)?)$/.test(String(name || '').replace(/[\s\u3000]+/g, ''));
  }

  function productKind(row, catalogNames) {
    const name = row.productName;
    if (isFireBrickPrint(name, catalogNames)) return { type: 'fire-brick' };
    const key = normalizeName(name);
    const family = Object.keys(CONFIRMED_NAMES).find((item) => CONFIRMED_NAMES[item].has(key));
    if (!family) return null;
    const explicit3D = key.includes('3d');
    const selectedPrintedCatalogName = row.catalogMatched === true && row.printSelected === true;
    return explicit3D || selectedPrintedCatalogName ? { type: '3d', family } : null;
  }

  function warningResult(message, extra = {}) {
    return { recognized: true, fee: null, feeName: '', packageType: '', warning: message, ...extra };
  }

  function analyze(rows, catalogNames = []) {
    const activeRows = rows.filter((row) => row.hasInput);
    if (!activeRows.length) return { recognized: false, fee: null, feeName: '', packageType: '', warning: '' };

    const kinds = activeRows.map((row) => productKind(row, catalogNames));
    if (!kinds.some(Boolean)) {
      const unknown3D = activeRows.some((row) => normalizeName(row.productName).includes('3d'));
      return unknown3D
        ? warningResult('3D产品名称不在已确认的五类中，请人工核实包装费。')
        : { recognized: false, fee: null, feeName: '', packageType: '', warning: '' };
    }
    if (kinds.some((kind) => !kind)) {
      return warningResult('3D包装不能与普通产品混合自动匹配，请人工确认包装费。');
    }

    const normalized = activeRows.map((row, index) => ({
      ...row,
      kind: kinds[index],
      specKey: normalizeSpec(row.specText)
    }));
    if (normalized.some((row) => !row.specKey)) {
      return warningResult('有产品规格无法识别，请人工确认包装费。');
    }

    const specKeys = new Set(normalized.map((row) => row.specKey));
    if (specKeys.size !== 1) {
      return warningResult('存在混合规格，未自动匹配包装费；请人工确认。');
    }

    const specKey = normalized[0].specKey;
    const isSmall = specKey === '1200*600';
    const only3D = normalized.every((row) => row.kind.type === '3d');
    const onlyBrick = normalized.every((row) => row.kind.type === 'fire-brick');
    if (!isSmall && onlyBrick) {
      return warningResult('火烧面砖纹打印仅1200*600规格支持自动包装费，其他尺寸请人工确认。', { specKey });
    }
    if (!isSmall && (!only3D || !CONFIRMED_LARGE_SPECS.has(specKey))) {
      return warningResult('该3D产品规格不在已确认的大尺寸包装范围内，请人工确认。', { specKey });
    }

    if (normalized.some((row) => row.quantityValid !== true
      || !Number.isSafeInteger(Number(row.quantity)) || Number(row.quantity) <= 0)) {
      return warningResult('请为所有产品填写有效的正整数片数后再匹配包装费。', { specKey });
    }

    const quantity = normalized.reduce((sum, row) => sum + Number(row.quantity), 0);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      return warningResult('合计片数超出安全范围，请人工确认包装费。', { specKey });
    }

    if (isSmall) {
      if (quantity <= 10) {
        return { recognized: true, fee: 30, feeName: '夹板包装费', packageType: 'plywood', quantity, specKey, warning: '' };
      }
      return { recognized: true, fee: 100, feeName: '木箱费', packageType: 'small-crate', quantity, specKey, warning: '' };
    }

    if (quantity <= 6) {
      return { recognized: true, fee: 100, feeName: '卷筒包装费', packageType: 'roll', quantity, specKey, warning: '' };
    }
    return { recognized: true, fee: 260, feeName: '木箱费', packageType: 'large-crate', quantity, specKey, warning: '' };
  }

  function manualFreightQuestion(address, rows, packaging) {
    const items = rows.filter((row) => row.hasInput).map((row) => {
      const name = String(row.productName || '').trim() || '产品待补';
      const spec = String(row.specText || '').trim() || '规格待补';
      const quantity = String(row.quantityText ?? row.quantity ?? '').trim();
      return `${name}${spec}*${quantity ? `${quantity}片` : '数量待补'}`;
    });
    const packageLine = packaging?.packageType && !packaging.warning
      ? `已匹配的包装：${({ roll: '卷筒包装', plywood: '夹板包装', 'small-crate': '木箱包装', 'large-crate': '木箱包装' })[packaging.packageType] || '包装待人工确认'}`
      : `包装未自动匹配：${packaging?.warning || '请人工确认'}`;
    return [String(address || '').trim() || '请填写收货地址', '', ...items, packageLine, '请确认包装尺寸和毛重'].join('\n');
  }

  root.NingboOrderPackaging = { analyze, normalizeSpec, isFireBrickAlias, manualFreightQuestion };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NingboOrderPackaging;
})(typeof window !== 'undefined' ? window : globalThis);
