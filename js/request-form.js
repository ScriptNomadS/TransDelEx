/**
 * Request form: country select, validation, submission.
 * The endpoint is the form's own `action`; the payload is sent as JSON.
 */

import { createRecaptcha } from './recaptcha.js';

const MESSAGES = {
  required: 'Заповніть це поле',
  email: 'Вкажіть коректний e-mail',
  phone: 'Вкажіть коректний номер телефону',
  captcha: 'Підтвердіть, що ви не робот',
  success: 'Дякуємо! Заявку відправлено, ми зв’яжемось з вами найближчим часом.',
  failure: 'Не вдалося відправити заявку. Спробуйте ще раз пізніше.',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fieldNodes(form, name) {
  const control = form.elements[name];
  const holder = control.closest('.phone') ?? control;
  const error = document.getElementById(`${control.id}-error`);
  return { control, holder, error };
}

function setError(form, name, message) {
  const { control, holder, error } = fieldNodes(form, name);
  if (message) {
    holder.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', error.id);
  } else {
    holder.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  }
  error.textContent = message ?? '';
  error.hidden = !message;
}

function validate(form) {
  const errors = {};
  const value = (name) => form.elements[name].value.trim();

  if (!value('name')) errors.name = MESSAGES.required;
  if (form.elements.company && !value('company')) errors.company = MESSAGES.required;
  if (form.elements.fleet && !form.elements.fleet.value) errors.fleet = MESSAGES.required;

  if (!value('email')) errors.email = MESSAGES.required;
  else if (!EMAIL_RE.test(value('email'))) errors.email = MESSAGES.email;

  const digits = value('phone').replace(/\D/g, '');
  if (!value('phone')) errors.phone = MESSAGES.required;
  else if (digits.length < 6 || digits.length > 12) errors.phone = MESSAGES.phone;

  return errors;
}

export function initRequestForm(form) {
  const dialog = form.closest('dialog');
  const dial = form.elements.dial;
  const flagUse = form.querySelector('[data-flag-use]');
  const codeLabel = form.querySelector('[data-dial-code]');
  const status = form.querySelector('.request__status');
  const submit = form.querySelector('[type="submit"]');
  const recaptcha = createRecaptcha(form.querySelector('[data-recaptcha]'));
  const names = ['name', 'phone', 'email', 'company', 'fleet'].filter((name) => form.elements[name]);
  const controller = new AbortController();
  const { signal } = controller;

  const showStatus = (state, text) => {
    status.hidden = !text;
    status.textContent = text ?? '';
    if (state) status.dataset.state = state;
    else delete status.dataset.state;
  };

  const syncCountry = () => {
    const option = dial.selectedOptions[0];
    flagUse.setAttribute('href', `#flag-${option.dataset.flag}`);
    codeLabel.textContent = option.value;
  };

  dial.addEventListener('change', syncCountry, { signal });
  syncCountry();

  // clear a field's error as soon as the user edits it
  form.addEventListener(
    'input',
    (event) => {
      const name = event.target.name;
      if (names.includes(name)) setError(form, name, null);
    },
    { signal },
  );

  dialog?.addEventListener(
    'modal:open',
    (event) => {
      form.elements.subject.value = event.detail.trigger?.dataset.subject ?? '';
      showStatus(null, '');
      recaptcha?.render().catch(() => showStatus('error', MESSAGES.failure));
    },
    { signal },
  );

  if (!dialog && recaptcha) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      recaptcha.render().catch(() => showStatus('error', MESSAGES.failure));
    });
    observer.observe(form);
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  }

  dialog?.addEventListener(
    'modal:close',
    () => {
      names.forEach((name) => setError(form, name, null));
      showStatus(null, '');
    },
    { signal },
  );

  form.addEventListener(
    'submit',
    async (event) => {
      event.preventDefault();

      const errors = validate(form);
      names.forEach((name) => setError(form, name, errors[name] ?? null));
      const firstInvalid = names.find((name) => errors[name]);
      if (firstInvalid) {
        form.elements[firstInvalid].focus();
        return;
      }

      const token = recaptcha?.getToken() ?? '';
      if (recaptcha && !token) {
        showStatus('error', MESSAGES.captcha);
        return;
      }

      const payload = {
        subject: form.elements.subject.value,
        name: form.elements.name.value.trim(),
        phone: `${dial.value} ${form.elements.phone.value.trim()}`,
        email: form.elements.email.value.trim(),
        company: form.elements.company?.value.trim() ?? '',
        fleet: form.elements.fleet?.value ?? '',
        message: form.elements.message?.value.trim() ?? '',
        calculation: form.elements.calculation?.value ?? '',
        ...(token && { recaptcha: token }),
      };

      submit.disabled = true;
      showStatus(null, '');
      try {
        const response = await fetch(form.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        form.reset();
        syncCountry();
        showStatus('success', MESSAGES.success);
      } catch (error) {
        if (error.name === 'AbortError') return;
        showStatus('error', MESSAGES.failure);
      } finally {
        submit.disabled = false;
        recaptcha?.reset();
      }
    },
    { signal },
  );

  return () => controller.abort();
}
