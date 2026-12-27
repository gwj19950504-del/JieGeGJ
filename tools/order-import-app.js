(function () {
  'use strict';
  const section = document.querySelector('#orderImportSection');
  const text = document.querySelector('#orderImportText');
  const preview = document.querySelector('#orderImportPreview');
  const undoButton = document.querySelector('#undoOrderImport');
  const confirmBox = document.querySelector('#orderImportConfirm');
  const accepted = document.querySelector('#acceptOrderImportDifference');
  const categoryWrap = document.querySelector('#orderImportCategoryWrap');
  const categoryChoice = document.querySelector('#orderImportZhejiangCategory');
  let timer = null;
  let undo = null;
  let appliedText = null;
  let applying = false;
  const dynamicIds = ['logisticsGroup', 'additionalProducts', 'otherAdditionalProducts', 'cementAdditionalProducts', 'concreteAdditionalProducts', 'concretePromoRows', 'meililaiFeeRows', 'customFeeRows'];
  const normalControls = () => Array.from(document.querySelectorAll('input, textarea, select')).filter(node => !section.contains(node));
  const radio = (name, value) => Array.from(document.querySelectorAll(`input[name="${name}"]`)).find(node => node.value === String(value));
  function choose(name, value) {
    const node = radio(name, value);
    if (!node) throw new Error(`无法还原选项：${name} / ${value}`);
    node.checked = true;
  }
  function setValue(node, value) { node.value = value === null || value === undefined ? '' : String(value); }
  function manualPrice(node, value) {
    setValue(node, value);
    node.dataset.manualOverride = '1';
    delete node.dataset.autoPrice;
  }
  function capture() {
    return {
      containers: dynamicIds.map(id => { const node = document.getElementById(id); return { node, children:Array.from(node.childNodes) }; }),
      controls: normalControls().filter(node => node !== els.warehouseMonthSeq).map(node => ({ node, value:node.value, checked:node.checked, disabled:node.disabled, readOnly:node.readOnly, options:node.tagName === 'SELECT' ? node.innerHTML : null })),
      datasets: Array.from(document.querySelectorAll('main *')).filter(node => !section.contains(node)).map(node => ({node, data:{...node.dataset}, className:node.getAttribute('class'), hidden:node.hidden})),
      hints: Array.from(document.querySelectorAll('.ningbo-hint, .catalog-product-note, .catalog-spec-label, #formNotice')).map(node=>({node,text:node.textContent})),
      manual:manualResultMode, result:els.result.innerHTML, scope:activeOrderScope, drafts:new Map(orderScopes), leifanReturnDraft,
      importedReview,
      focus:document.activeElement, scrollX:window.scrollX, scrollY:window.scrollY
    };
  }
  function restore(snapshot) {
    snapshot.containers.forEach(({node,children}) => node.replaceChildren(...children));
    snapshot.controls.forEach(saved => {
      if (saved.options !== null) saved.node.innerHTML = saved.options;
      saved.node.value = saved.value;
      if (saved.checked !== undefined) saved.node.checked = saved.checked;
      saved.node.disabled = saved.disabled;
      if (saved.readOnly !== undefined) saved.node.readOnly = saved.readOnly;
    });
    snapshot.datasets.forEach(({node,data}) => { Object.keys(node.dataset).forEach(key => delete node.dataset[key]); Object.assign(node.dataset,data); });
    activeOrderScope = snapshot.scope;
    importedReview = snapshot.importedReview;
    orderScopes.clear();
    snapshot.drafts.forEach((draft,key) => orderScopes.set(key,draft));
    leifanReturnDraft = snapshot.leifanReturnDraft;
    manualResultMode = snapshot.manual;
    calculate();
    snapshot.datasets.forEach(({node,className,hidden})=>{if(className===null)node.removeAttribute('class');else node.setAttribute('class',className);node.hidden=hidden;});
    snapshot.hints.forEach(({node,text})=>node.textContent=text);
    setRepairAgentExpanded(!els.repairAgentBody.hidden);
    if (snapshot.manual) els.result.innerHTML = snapshot.result;
    snapshot.focus?.focus({preventScroll:true});
    window.scrollTo(snapshot.scrollX,snapshot.scrollY);
  }
  function normalizedSpec(value) { return String(value).replace(/[×xX＊]/g,'*').replace(/\s|mm|毫米|硬质-?|软质-?/gi,''); }
  // 只接受“货物明细”中的整项；先试填，再用当前开单函数逐字核验面积、单价及合计。
  // 未知价格、重复项和不适用的仓库/品类均保留原文，不以新价替换旧价。
  function restoreDetailCharges(state, plan) {
    const zhejiang = plan.group === '浙江仓';
    const cement = plan.category === 'cement';
    if (!plan.candidates.length || (!zhejiang && !cement)) return;
    function match(prefix, check, qty, fees) {
      const lines = plan.candidates.filter(item => item.line.startsWith(prefix));
      lines.forEach(item => plan.unverified.add(item));
      if (lines.length !== 1) return;
      const item = lines[0];
      if (state.extraLines.filter(line => line === item.line).length !== 1) return;
      const original = qty?.value;
      if (qty) {
        const tail = item.line.slice(prefix.length);
        const count = tail.startsWith('：') ? 1 : Number(/^\*(\d+)/.exec(tail)?.[1]);
        if (!Number.isSafeInteger(count) || count < 1) return;
        setValue(qty, count);
      }
      check.checked = true;
      const calculated = fees();
      if (!Number.isSafeInteger(calculated.amount) || !calculated.lines.includes(item.line)) {
        check.checked = false;
        if (qty) qty.value = original;
        return;
      }
      plan.matched.add(item);
      plan.unverified.delete(item);
    }
    if (plan.category === 'liujin' || plan.category === 'sandstone') {
      const area = liujinRows().map(readLiujinProduct).reduce((sum, item) => sum + item.area, 0);
      match('防水', els.waterproofCoating, null, () => coatingLines(area));
      match('耐磨罩面', els.wearCoating, null, () => coatingLines(area));
    }
    if (plan.category === 'liujin') {
      for (const row of repairAgentRows()) match('修补剂' + row.weight + 'g', row.checked, row.qty, repairAgentFees);
    }
    if (cement) {
      match('胶', els.cementGlue, els.cementGlueQty, cementAccessoryLines);
      match('保护剂1KG', els.cementProtect1kg, els.cementProtect1kgQty, cementAccessoryLines);
      match('保护剂5KG', els.cementProtect5kg, els.cementProtect5kgQty, cementAccessoryLines);
      return;
    }
    match('胶水', els.zhejiangGlue, els.zhejiangGlueQty, zhejiangAccessoryFees);
    match('保护剂1KG', els.zhejiangProtect1kg, els.zhejiangProtect1kgQty, zhejiangAccessoryFees);
    match('保护剂5KG', els.zhejiangProtect5kg, els.zhejiangProtect5kgQty, zhejiangAccessoryFees);
  }
  function preflight(state, candidates = []) {
    if (!state.products.length || state.products.length > 5) throw new Error('现有开单表单支持1至5个产品，请只粘贴对应的一张完整订单。');
    const notices=[];

    let group = state.customWarehouse ? '自选仓' : state.warehouse;
    let category = 'other';
    let specKeys = [];
    if (['松诺','168'].includes(group)) { group='混凝土仓'; category='songnuo'; }
    else if (['苏州仓','华中仓','淮海仓','昌盛仓'].includes(group)) { group='水泥板仓库'; category='cement'; }
    else if (!['浙江仓','宁波仓','美利来'].includes(group)) {
      if(state.sourceKd!==null)throw new Error('无法确定旧单仓库，不能改用自选仓回填。');
      group='自选仓'; category='custom';
    }
    if (group==='自选仓' && state.products.length!==1) throw new Error('自选仓现有表单仅支持单产品，不能把多产品订单合并回填。');
    if (group==='自选仓' && (state.fees.crateFee || state.fees.processingFee)) throw new Error('自选仓的包装/加工费用需要明确附加费用字段，请人工核对，当前单未改变。');
    if (group==='浙江仓') {
      category=categoryChoice.value;
      if(!category)throw new Error('已识别浙江仓旧单。正文没有记录品类，请先在下方选择原单品类，再自动还原。');
      const list = category==='sandstone' ? sandstoneSpecs : specs;
      specKeys=state.products.map(item => {
        const carving = category==='liujin' && productData.findEngraving(item.name);
        if (carving) {
          const match = [...specs, productData.engravingSpec].find(spec => spec.value === carving.specKey);
          if (!match || /软质/.test(item.spec) || normalizedSpec(match.label)!==normalizedSpec(item.spec)) {
            throw new Error(item.name+' 与旧单雕刻规格不一致，请先核对名称与厚度。');
          }
          return match.value;
        }
        const matches=list.filter(spec => {
          if(normalizedSpec(spec.label)===normalizedSpec(item.spec))return true;
          return /软质/.test(item.spec) && spec.material==='soft' && normalizedSpec(spec.label).split('*').slice(0,2).join('*')===normalizedSpec(item.spec);
        });
        return matches.length===1 ? matches[0].value : null;
      });
      if(category!=='other' && (!specKeys.every(Boolean) || !state.products.every(item=>item.priceBasis==='area' && item.unit==='piece')))throw new Error('该品类规格无法唯一匹配现有计价/重量规则，请核对原单品类与规格。');
      if(category==='other' && (state.fees.db || state.shippingSummary))throw new Error('其它品类的旧重量/包装不能随新数量自动重算，请人工核对后开单。');
    }
    if (!radio('greenCount',state.greenCount) && state.greenCount!=='0') throw new Error('人员编号无法匹配当前选项，请核对旧单。');
    if (!radio('xCode',state.xCode)) throw new Error('客户标记无法匹配当前选项，请核对旧单。');
    const logisticsKey=group==='自选仓'?'自选仓':state.warehouse;
    const availableLogistics=logisticsByWarehouse[logisticsKey] || [];
    // Both existing pickup options generate the same 工厂自提 wording.
    const logistics=state.logistics==='工厂自提' && !availableLogistics.includes('工厂自提') && availableLogistics.includes('自提') ? '自提' : state.logistics;
    if (logistics && !availableLogistics.includes(logistics)) notices.push(`物流“${state.logistics}”不在当前仓库选项中，未猜选，请手动核对。`);
    for (const item of state.products) {
      if (category==='songnuo' && item.unit!=='area') throw new Error('混凝土需要原单中的面积明细，不能由片数猜算。');
      if (category!=='songnuo' && category!=='custom' && item.unit!=='piece') throw new Error('该仓库需要片数明细，不能由面积猜算片数。');
      if (category==='other' && item.priceBasis==='area' && !areaFromSpecText(item.spec)) notices.push('缺少完整规格，暂保留原明细的单片价；补齐规格后请核对计价方式。');
    }
    return {group,category,specKeys,logistics:availableLogistics.includes(logistics)?logistics:'',notices,candidates,matched:new Set(),unverified:new Set()};
  }
  function fill(state, plan) {
    const newIndex=els.orderIndex.value;
    resetForNextOrder();
    els.orderIndex.value=newIndex;
    normalControls().forEach(node=>{delete node.dataset.autoPrice;delete node.dataset.manualOverride;});
    choose('warehouse',plan.group);
    if(plan.group==='混凝土仓') choose('concreteWarehouse',state.warehouse);
    if(plan.group==='水泥板仓库') choose('cementWarehouse',state.warehouse);
    if(plan.group==='自选仓') setValue(els.customWarehouseName,state.warehouse);
    choose('category',['liujin','sandstone','other'].includes(plan.category)?plan.category:'other');
    activeOrderScope=orderScopeKey();
    setGreenCount(state.greenCount==='0'?'':state.greenCount);
    setXCode(state.xCode);
    setValue(els.receiverName,state.receiver.name);
    setValue(els.receiverPhone,state.receiver.phone);
    setValue(els.receiverAddress,state.receiver.address);
    els.receiverRaw.value=[state.receiver.name,state.receiver.phone,state.receiver.address].filter(Boolean).join('，');
    renderLogistics();
    document.querySelectorAll('input[name="logistics"]').forEach(node=>node.checked=node.value===plan.logistics);
    document.querySelectorAll('input[name="freightPay"]').forEach(node=>node.checked=node.value===state.freightPay);
    setValue(els.freightAmount,state.freightAmount);
    els.freightAmount.dataset.bestFreightFill='manual';
    renderSpecOptions();
    if (plan.category==='other') {
      setOtherProductCount(state.products.length);
      renderOtherAdditionalProducts();
      otherRows().forEach((row,index)=>{
        const item=state.products[index];
        setValue(row.productName,item.name);
        if(row.matchTools) delete row.matchTools.dataset.product;
        syncNingboProductRow(row,false,false);
        setValue(row.specText,item.spec);
        syncNingboSpecSelect(row);
        setValue(row.qty,item.quantity);
        manualPrice(row.sqmPrice,item.priceBasis==='area'?item.basisPrice:'');
        setValue(row.unitPrice,item.priceBasis==='piece' || !areaFromSpecText(item.spec)?item.unitPrice:'');
        if (isCatalogWarehouseActive()) {
          delete row.specText.dataset.catalogSpec;
          for (const field of [row.specText, row.sqmPrice, row.unitPrice]) {
            field.dataset.importedFor = normalizeLookupText(item.name);
          }
        }
      });
      setValue(els.otherDb,state.fees.db || '');
    } else if (plan.category==='liujin' || plan.category==='sandstone') {
      setProductCount(state.products.length);
      renderAdditionalProducts();
      liujinRows().forEach((row,index)=>{
        const item=state.products[index];
        setValue(row.productName,item.name);
        const carving = plan.category==='liujin' && productData.findEngraving(item.name);
        if (carving && !applyEngravingMatch(row.specSelect,row.sqmPrice,row.productName,carving)) {
          throw new Error('无法还原雕刻规格：'+item.name);
        }
        row.specSelect.value=plan.specKeys[index];
        setValue(row.qty,item.quantity);
        manualPrice(row.sqmPrice,item.basisPrice);
        if (carving) {
          row.sqmPrice.dataset.liujinManualOverride='1';
          row.sqmPrice.dataset.engravingManualOverride='1';
        }
      });
    } else if (plan.category==='cement') {
      setCementProductCount(state.products.length);
      renderCementAdditionalProducts();
      cementRows().forEach((row,index)=>{const item=state.products[index];setValue(row.productName,item.name);setValue(row.specText,item.spec);setValue(row.qty,item.quantity);setValue(row.unitPrice,item.unitPrice);});
    } else if (plan.category==='songnuo') {
      setConcreteProductCount(state.products.length);
      renderConcreteAdditionalProducts();
      concreteRows().forEach((row,index)=>{
        const item=state.products[index];
        setValue(row.productName,item.name);
        choose(row.specPresetName,'custom');
        setValue(row.specText,item.spec);
        setValue(row.area,item.quantity);
        manualPrice(row.sqmPrice,item.unitPrice);
        row.materialAmount.value='';
      });
    } else {
      const item=state.products[0];
      choose('customPriceMode',item.unit==='area'?'sqm':'piece');
      setValue(els.customProductName,item.name);setValue(els.customSpecText,item.spec);
      setValue(els.customQty,item.quantity);setValue(els.customUnitPrice,item.unitPrice);
      els.customDetail.value='';els.customPriceNote.value='';els.customFeeRows.innerHTML='';
    }
    els.normalTaxAuto.checked=false;els.specialTaxAuto.checked=false;
    setValue(els.taxAmount,state.fees.taxAmount || '');
    setValue(els.processingFee,state.fees.processingFee || '');
    setValue(els.promotionFee,state.fees.promotionFee || '');
    els.promotionFee.dataset.leifanFee='import';
    els.meililaiManualPackaging.checked=plan.group==='美利来';
    setValue(els.crateFee,state.fees.crateFee || '');
    if(plan.group==='宁波仓') {
      els.crateFee.dataset.ningboPackagingImported='1';
      if(state.fees.crateFeeLabel) els.crateFee.dataset.ningboPackagingImportedLabel=state.fees.crateFeeLabel;
    }
    setValue(els.totalAmount,state.total);
    clearPaymentChoice();
    // Keep the exact original payment text; choose matching controls only for convenience.
    const methods=Array.from(document.querySelectorAll('input[name="paymentMethod"]')).sort((a,b)=>b.value.length-a.value.length);
    const method=methods.find(node=>state.payment===node.value || state.payment.startsWith(node.value+'-'));
    if(method) { method.checked=true; const channel=radio('paymentChannel',state.payment.slice(method.value.length+1));if(channel)channel.checked=true; }
    setValue(els.payment,state.payment);
    if(state.deposit) {els.depositEnabled.checked=state.total!==null;setValue(els.depositAmount,state.deposit.amount);}
    if(state.allocation) {els.allocationEnabled.checked=true;setValue(els.allocationText,state.allocation);}
    syncRemarkPresetAvailability();
    document.querySelectorAll('.remarkPreset').forEach(node=>node.checked=false);
    restoreDetailCharges(state,plan);
    let remark=state.remark==='无'?'':state.remark;
    const coatingTail = (els.wearCoating.checked ? '【耐磨罩面】' : '') + (els.waterproofCoating.checked ? '【做好防水】' : '');
    if (coatingTail && remark.endsWith(coatingTail)) remark = remark.slice(0,-coatingTail.length);
    // 自动方向标签位于手写内容和固定快捷备注之间。只拆这一处，手写说明原样保留。
    const direction='【注意纹路统一方向】';
    const offset=remark.lastIndexOf(direction);
    if (offset>=0 && plan.category==='other' && isCatalogWarehouseActive()
        && state.products.some(item=>isDirectionalStone(item.name))) {
      const tail=remark.slice(offset+direction.length);
      const presets=Array.from(document.querySelectorAll('.remarkPreset'),node=>node.value);
      if (!presets.reduce((rest,value)=>rest.startsWith(value)?rest.slice(value.length):rest,tail).trim()) {
        els.remarkCustom.dataset.directionOffset=String(offset);
        remark=remark.slice(0,offset)+tail;
      }
    }
    els.remarkCustom.value=[remark,state.processingNote && !remark.includes(state.processingNote)?'加工说明：'+state.processingNote:''].filter(Boolean).join('\n');
    manualResultMode=false;
    calculate();
    const invalid=orderValidationError();
    return invalid;
  }
  function clear() {
    if(applying)return;
    importedReview=null;
    document.getElementById('orderChanges').hidden=true;
    clearTimeout(timer);timer=null;undo=null;appliedText=null;text.value='';
    undoButton.disabled=true;confirmBox.hidden=true;accepted.checked=false;categoryWrap.hidden=true;categoryChoice.value='';
    preview.textContent='输入完整开单后自动还原；可撤销恢复回填前的表单和正文。粘贴的原文仅在本页处理，不上传。';
  }
  function run(allowDifference=false) {
    clearTimeout(timer);timer=null;
    const source=text.value;
    if(source===appliedText){preview.textContent='这份原文已处理，不会重复覆盖你修改的数量或金额；需要再次还原请点击“重新识别”。';return;}
    confirmBox.hidden=true;
    const result=window.OrderImportCore.parse(source);
    categoryWrap.hidden=Boolean(result.state?.customWarehouse) || result.state?.warehouse!=='浙江仓';
    if(!result.ok){preview.textContent='暂不能回填，当前开单未改变：\n'+result.errors.join('\n');return;}
    let plan;
    try {plan=preflight(result.state,result.chargeCandidates);} catch(error){preview.textContent='暂不能回填，当前开单未改变：\n'+error.message;return;}
    const snapshot=capture();
    applying=true;
    try {
      importedReview=null;
      const incomplete=fill(result.state,plan);
      const actualMaterial=Number(els.materialPreview.textContent);
      const expectedMaterial=result.state.products.reduce((sum,item)=>sum+item.lineAmount,0);
      const differences=[...result.warnings];
      if(Math.abs(actualMaterial-expectedMaterial)>0.05) differences.push(`材料费：原单${money(expectedMaterial)}，当前明细计算${money(actualMaterial)}。`);
      const matched = [...plan.matched];
      const pending = result.state.extraLines.filter(line=>!matched.some(item=>item.line===line));
      if(pending.length) plan.notices.push('以下原文未自动计入费用，请在上方补充核对：\n'+pending.join('\n'));
      const partial=result.state.total===null || pending.length || incomplete;
      if (plan.unverified.size) {
        differences.push('以下费用与当前规则不符或明细重复，未计入 KD；确认还原后请手工核对补齐：', ...[...plan.unverified].map(item => item.line));
      }
      if(!partial && result.state.sourceKd!==null && Math.abs(Number(els.kdPreview.textContent)-result.state.sourceKd)>0.05) differences.push(`KD：原单${money(result.state.sourceKd)}，按当前规则计算${els.kdPreview.textContent}。`);
      if(differences.length && (!partial || plan.unverified.size) && !allowDifference) {
        restore(snapshot);
        confirmBox.hidden=false;accepted.checked=false;
        preview.textContent='已识别，但发现需核对的差异，当前开单未改变：\n'+differences.join('\n');
        return;
      }
      undo=snapshot;appliedText=source;undoButton.disabled=false;
      importedReview={
        scope:orderScopeKey(), quantities:orderQuantities(currentCategory()),
        material:expectedMaterial, crate:Number(result.state.fees.crateFee || 0),
        freight:Number(result.state.freightAmount || 0), total:result.state.total,
        pay:currentFreightPay(), logistics:currentLogistics(), kept:{}
      };
      const notices=[...result.notices.filter(notice=>!matched.some(item=>item.notice===notice)),...plan.notices,...(incomplete?[incomplete]:[])];
      preview.textContent=`已还原 ${result.state.warehouse} · ${result.state.products.length} 个产品。\n旧单号 ${result.state.sourceOrderNo} 仅供核对；新单号沿用当前日期及上方编号。\n${result.state.total===null?'原文缺少合计，已留空，请补充后再开单。':`保留原合计 ${money(result.state.total)} 元。`}已保留明确识别的单价与费用；缺项不猜填，税金不倒推税率。`+(notices.length?'\n待核对/未回填信息：\n'+[...new Set(notices)].join('\n'):'')+(differences.length?'\n'+(partial?'待核对差异：':'已确认差异：')+'\n'+differences.join('\n'):'');
      text.focus({preventScroll:true});window.scrollTo(snapshot.scrollX,snapshot.scrollY);
    } catch(error) {
      restore(snapshot);
      preview.textContent='未完成回填，已恢复原开单：\n'+error.message;
    } finally {applying=false;}
  }
  text.addEventListener('input',event=>{
    clearTimeout(timer);accepted.checked=false;confirmBox.hidden=true;categoryChoice.value='';categoryWrap.hidden=true;
    preview.textContent='正在识别，当前开单未改变…';
    if(!event.isComposing)timer=setTimeout(()=>run(),250);
  });
  text.addEventListener('compositionend',()=>{clearTimeout(timer);timer=setTimeout(()=>run(),250);});
  categoryChoice.addEventListener('change',()=>{accepted.checked=false;appliedText=null;run();});
  document.querySelector('#retryOrderImport').addEventListener('click',()=>{appliedText=null;run();});
  document.querySelector('#clearOrderImport').addEventListener('click',clear);
  document.querySelector('#confirmOrderImport').addEventListener('click',()=>{if(accepted.checked)run(true);});
  undoButton.addEventListener('click',()=>{
    if(!undo)return;
    clearTimeout(timer);applying=true;
    try {restore(undo);} finally {applying=false;}
    undo=null;appliedText=text.value;undoButton.disabled=true;confirmBox.hidden=true;accepted.checked=false;
    preview.textContent='已撤销，恢复回填前的表单和正文。需要再次还原请点击“重新识别”。';
  });
  document.addEventListener('input',event=>{
    if(applying || section.contains(event.target) || !timer)return;
    clearTimeout(timer);timer=null;
    preview.textContent='检测到你正在修改开单，已停止待执行的自动回填；需要还原请点击“重新识别”。';
  },true);
  function loadSaved(source, category) {
    text.value=source;
    categoryChoice.value=category;
    appliedText=null;
    accepted.checked=false;
    run();
    preview.scrollIntoView({block:'center'});
  }
  window.OrderImportApp={clear,loadSaved};
})();
