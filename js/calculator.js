/**
 * Cost calculator: a 4-step wizard followed by a result screen with a request form.
 *
 * Service cost comes straight from the pricing section: every `.plan[data-price]` card
 * carries its price per car/month and the minimum fleet size it applies from,
 * so the numbers can never drift from what the tariffs show.
 * `.plan[data-plan="corporate"]` has no price (individual terms): from its threshold
 * the cost is shown as a lower bound ("від").
 */

/**
 * Savings model — business assumptions, adjust to the company's real figures.
 * All of them are applied to the user's answers in `calculate()`.
 */
export const ASSUMPTIONS = {
  workingDays: 22,          // working days per month
  mileageReduction: 0.15,   // share of mileage removed by route optimisation
  costPerKm: 0.25,          // fuel + wear, € per km
  logistTimeSaving: 0.5,    // share of the logist's routine time that gets automated
  ordersGrowth: 0.15,       // extra deliveries the same fleet can serve per day
};

const FLEET_STEPS = [1, 5, 10, 20, 30];

const QUESTIONS = [
  'Скільки у вас авто?',
  'Який у вас середній пробіг на день?',
  'Середня кількість точок доставки в день?',
  'Середній час роботи логіста на день?',
];

// accepted range for each numeric answer (steps 2–4)
const LIMITS = { km: [1, 2000], points: [1, 5000], hours: [1, 24] };

const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const euro = (value) => `€ ${number.format(value)}`;

function readTariffs(scope) {
  return [...scope.querySelectorAll('.plan[data-plan]')]
    .map((plan) => ({
      id: plan.dataset.plan,
      name: plan.querySelector('.plan__title').textContent.trim(),
      price: plan.dataset.price ? Number(plan.dataset.price) : null,
      minCars: Number(plan.dataset.minCars),
    }))
    .sort((a, b) => b.minCars - a.minCars);
}

/** The most capable tariff whose fleet threshold the user's fleet reaches. */
function pickTariff(tariffs, cars) {
  return tariffs.find((tariff) => cars >= tariff.minCars) ?? tariffs[tariffs.length - 1];
}

export function calculate({ cars, km, points, hours }, tariffs) {
  const tariff = pickTariff(tariffs, cars);
  // corporate has no list price: show the extended-tariff rate as a lower bound
  const rateSource = tariff.price ?? tariffs.find((t) => t.price && t.id === 'extended')?.price ?? 0;
  const cost = cars * rateSource;
  const a = ASSUMPTIONS;

  return {
    tariff,
    costIsFrom: tariff.price === null,
    cost,
    saving: cars * km * a.workingDays * a.mileageReduction * a.costPerKm,
    hoursSaved: hours * a.workingDays * a.logistTimeSaving,
    extraOrders: Math.ceil(points * a.ordersGrowth),
  };
}

export function initCalculator(root) {
  const controller = new AbortController();
  const { signal } = controller;

  const panels = new Map(
    [...root.querySelectorAll('[data-calc-step]')].map((el) => [el.dataset.calcStep, el]),
  );
  const question = root.querySelector('[data-calc-question]');
  const resultHead = root.querySelector('[data-calc-result-head]');
  const counter = root.querySelector('[data-calc-counter]');
  const current = counter.querySelector('.calc__current');
  const prev = root.querySelector('[data-calc-prev]');
  const next = root.querySelector('[data-calc-next]');
  const slider = root.querySelector('[data-slider]');
  const stops = [...slider.querySelectorAll('.slider__stop')];
  const segments = [...slider.querySelectorAll('.slider__segment')];
  const inputs = {
    km: root.querySelector('#calc-km'),
    points: root.querySelector('#calc-points'),
    hours: root.querySelector('#calc-hours'),
  };
  const form = root.querySelector('#calc-form');
  const tariffs = readTariffs(document);
  const out = (key) => root.querySelector(`[data-out="${key}"]`);

  const state = { step: 1, fleetIndex: 0 };

  const valueOf = (key) => {
    const raw = inputs[key].value;
    const value = raw === '' ? NaN : Number(raw);
    const [min, max] = LIMITS[key];
    return value >= min && value <= max ? value : NaN;
  };

  const isStepValid = () => {
    if (state.step === 1 || state.step === 5) return true;
    return !Number.isNaN(valueOf(['km', 'points', 'hours'][state.step - 2]));
  };

  /* ---- slider ---------------------------------------------------------- */

  const positionThumb = () => {
    const stop = stops[state.fleetIndex];
    const center = stop.offsetLeft + stop.offsetWidth / 2;
    slider.style.setProperty('--thumb-x', `${center}px`);
  };

  const renderSlider = () => {
    stops.forEach((stop, index) => {
      const selected = index === state.fleetIndex;
      stop.setAttribute('aria-checked', String(selected));
      stop.tabIndex = selected ? 0 : -1;
      stop.classList.toggle('is-reached', index <= state.fleetIndex);
    });
    segments.forEach((segment, index) => segment.classList.toggle('is-reached', index < state.fleetIndex));
    positionThumb();
  };

  const selectFleet = (index, { focus = false } = {}) => {
    state.fleetIndex = Math.max(0, Math.min(stops.length - 1, index));
    renderSlider();
    if (focus) stops[state.fleetIndex].focus();
  };

  slider.addEventListener(
    'click',
    (event) => {
      const stop = event.target.closest('.slider__stop');
      if (stop) selectFleet(stops.indexOf(stop));
    },
    { signal },
  );

  slider.addEventListener(
    'keydown',
    (event) => {
      const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (delta) {
        event.preventDefault();
        selectFleet(state.fleetIndex + delta, { focus: true });
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        selectFleet(event.key === 'Home' ? 0 : stops.length - 1, { focus: true });
      }
    },
    { signal },
  );

  const resizeObserver = new ResizeObserver(positionThumb);
  resizeObserver.observe(slider);

  /* ---- numeric inputs -------------------------------------------------- */

  Object.values(inputs).forEach((input) => {
    input.addEventListener(
      'input',
      () => {
        input.value = input.value.replace(/\D/g, '').slice(0, Number(input.dataset.maxLength));
        next.disabled = !isStepValid();
      },
      { signal },
    );
    input.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter' && isStepValid()) go(1);
      },
      { signal },
    );
  });

  /* ---- result ---------------------------------------------------------- */

  const summarize = (answers, result) =>
    [
      `Авто: ${answers.cars}`,
      `пробіг: ${answers.km} км/день`,
      `точок доставки: ${answers.points}/день`,
      `робота логіста: ${answers.hours} год/день`,
      `тариф: ${result.tariff.name}`,
      `вартість: ${result.costIsFrom ? 'від ' : ''}${euro(result.cost)}/міс`,
      `економія: ${euro(result.saving)}/міс`,
      `економія часу логіста: ${number.format(result.hoursSaved)} год/міс`,
      `додаткові замовлення: +${result.extraOrders}/день`,
    ].join('; ');

  const renderResult = () => {
    const answers = {
      cars: FLEET_STEPS[state.fleetIndex],
      km: valueOf('km'),
      points: valueOf('points'),
      hours: valueOf('hours'),
    };
    const result = calculate(answers, tariffs);

    out('cost').textContent = `${result.costIsFrom ? 'від ' : ''}${euro(result.cost)} / міс`;
    out('saving').textContent = `${euro(result.saving)} / міс`;
    out('time').textContent = `${number.format(result.hoursSaved)} год / міс`;
    out('orders').textContent = `+${result.extraOrders} / день`;
    if (form) form.elements.calculation.value = summarize(answers, result);
  };

  /* ---- wizard navigation ----------------------------------------------- */

  const render = ({ focus = true } = {}) => {
    const isResult = state.step === 5;
    root.dataset.state = isResult ? 'result' : 'step';

    panels.forEach((panel, key) => {
      panel.hidden = key !== (isResult ? 'result' : String(state.step));
    });

    question.hidden = isResult;
    resultHead.hidden = !isResult;
    if (!isResult) {
      question.textContent = QUESTIONS[state.step - 1];
      current.textContent = String(state.step).padStart(2, '0');
      counter.setAttribute('aria-label', `Крок ${state.step} з 4`);
    }

    prev.classList.toggle('is-inactive', state.step === 1);
    prev.disabled = state.step === 1;
    next.hidden = isResult;
    next.disabled = !isStepValid();

    if (state.step === 1) positionThumb();
    if (!focus) return;
    const focusTarget = isResult
      ? form?.elements.name
      : panels.get(String(state.step)).querySelector('input, [aria-checked="true"]');
    focusTarget?.focus({ preventScroll: true });
  };

  function go(delta) {
    const target = state.step + delta;
    if (target < 1 || target > 5 || (delta > 0 && !isStepValid())) return;
    state.step = target;
    if (state.step === 5) renderResult();
    render();
  }

  prev.addEventListener('click', () => go(-1), { signal });
  next.addEventListener('click', () => go(1), { signal });

  render({ focus: false }); // the initial render must not steal focus from the page

  return () => {
    controller.abort();
    resizeObserver.disconnect();
  };
}
