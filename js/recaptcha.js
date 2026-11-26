/**
 * Lazy Google reCAPTCHA v2 loader.
 * The widget is rendered only when the container carries a non-empty data-sitekey,
 * and the Google script is requested on first use (when the dialog opens).
 */

const SCRIPT_SRC = 'https://www.google.com/recaptcha/api.js?render=explicit';
let scriptPromise = null;

function loadScript() {
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => window.grecaptcha.ready(() => resolve(window.grecaptcha));
    script.onerror = () => {
      scriptPromise = null; // allow a retry on the next open
      reject(new Error('reCAPTCHA failed to load'));
    };
    document.head.append(script);
  });
  return scriptPromise;
}

export function createRecaptcha(container) {
  const siteKey = container?.dataset.sitekey?.trim();
  if (!siteKey) return null;

  let widgetId = null;

  return {
    async render() {
      container.hidden = false;
      if (widgetId !== null) return;
      const grecaptcha = await loadScript();
      widgetId = grecaptcha.render(container, { sitekey: siteKey, theme: 'dark' });
    },
    getToken() {
      return widgetId === null ? '' : window.grecaptcha.getResponse(widgetId);
    },
    reset() {
      if (widgetId !== null) window.grecaptcha.reset(widgetId);
    },
  };
}
