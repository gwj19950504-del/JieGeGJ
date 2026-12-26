(function () {
    'use strict';

    function outOfRange(value) {
        return !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER;
    }

    function calculationError(values) {
        return values.some(outOfRange) ? '计算结果超出安全范围，请核对数量、规格和金额后再复制。' : '';
    }

    function numberError(root) {
        const inputs = [...root.querySelectorAll('input[type="number"]')];
        for (const input of inputs) {
            input.removeAttribute('aria-invalid');
        }
        const invalid = inputs.find((input) => !input.disabled
            && input.getClientRects().length > 0
            && (!input.validity.valid || (input.value !== '' && outOfRange(Number(input.value)))));
        if (!invalid) return '';
        invalid.setAttribute('aria-invalid', 'true');
        const label = invalid.labels?.[0]?.textContent.trim() || invalid.getAttribute('aria-label') || '数值';
        const hint = invalid.validationMessage || (invalid.value && outOfRange(Number(invalid.value)) ? '数字超出安全范围。' : '请输入有效数字');
        return `${label}填写无效：${hint} 请修正后再生成和复制。`;
    }

    window.InputValidation = { numberError, calculationError };
}());
