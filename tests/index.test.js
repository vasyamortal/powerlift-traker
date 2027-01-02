import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, 'inline app script should exist');

function createElement() {
  const classes = new Set();
  return {
    className: '',
    classList: {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      contains: value => classes.has(value),
      toggle(value, force) {
        const shouldAdd = force === undefined ? !classes.has(value) : force;
        if (shouldAdd) classes.add(value);
        else classes.delete(value);
        return shouldAdd;
      }
    },
    style: {},
    children: [],
    textContent: '',
    innerHTML: '',
    value: '',
    appendChild(child) { this.children.push(child); },
    click() {}
  };
}

function createApp() {
  let now = Date.parse('2025-01-01T12:00:00.000Z');
  let intervalId = 0;
  const intervals = new Map();
  const clearedIntervals = [];
  const storage = new Map();
  const elements = new Map();
  const listeners = [];
  const toasts = [];
  const clock = { get now() { return now; }, advance(ms) { now += ms; } };
  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  const document = {
    addEventListener(name, callback) { listeners.push({ name, callback }); },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, createElement());
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    createElement
  };
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); }
  };
  const context = vm.createContext({
    Date: FakeDate,
    document,
    window: { Telegram: null },
    navigator: {},
    localStorage,
    console: { log() {}, warn() {}, error() {}, debug() {} },
    setTimeout,
    clearTimeout,
    setInterval(callback, delay) {
      const id = ++intervalId;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) {
      clearedIntervals.push(id);
      intervals.delete(id);
    },
    confirm: () => true,
    Math,
    JSON,
    Promise
  });
  vm.runInContext(script, context, { filename: 'index.html' });
  context.showToast = (message, type) => toasts.push({ message, type });

  return {
    context,
    clock,
    intervals,
    clearedIntervals,
    storage,
    elements,
    listeners,
    toasts,
    run(expression) { return vm.runInContext(expression, context); },
    set(name, value) {
      context.__testValue = value;
      vm.runInContext(`${name} = __testValue`, context);
    },
    call(name, ...args) {
      context.__testArgs = args;
      return vm.runInContext(`${name}(...__testArgs)`, context);
    }
  };
}

function baseData(program = []) {
  return {
    program,
    oneRepMax: {},
    history: [],
    currentWorkout: null,
    settings: { barbellWeight: 20 },
    profile: { name: 'Атлет', gender: 'male', bodyWeight: 80, records: {} },
    manualPoints: [],
    _lastModified: 0
  };
}

function sampleExercise(overrides = {}) {
  return {
    exerciseId: 'exercise-1',
    name: 'Присед',
    targetReps: 5,
    targetWeight: 100,
    targetRpe: 8,
    plannedSetCount: 2,
    plannedSets: [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }],
    isBase: true,
    warmupSets: [{ weight: 60, reps: 5, completed: true }],
    sets: [
      { weight: 100, reps: 5, completed: true, rpe: '8', planIndex: 0 },
      { weight: 100, reps: 5, completed: false, rpe: '', planIndex: 1 }
    ],
    ...overrides
  };
}

function sampleSession(overrides = {}) {
  return {
    id: 'session-1',
    version: 1,
    dayIndex: 0,
    programDayId: 'day-1',
    dayName: 'День 1',
    startTime: '2025-01-01T11:00:00.000Z',
    exercises: [sampleExercise()],
    ...overrides
  };
}

function exercisePlan(id, options = {}) {
  const weight = options.weight ?? 100;
  const targetReps = options.reps ?? 5;
  const targetRpe = options.targetRpe ?? 8;
  const count = options.count ?? 2;
  return {
    id,
    name: options.name ?? 'Жим лёжа',
    sets: count,
    reps: targetReps,
    targetRpe,
    weightMode: options.weightMode ?? 'fixed',
    fixedWeight: weight,
    oneRm: options.oneRm ?? 100,
    oneRmPercent: options.percent ?? 80,
    increment: 2.5
  };
}

function completedHistoryExercise(id, options = {}) {
  const weight = options.weight ?? 100;
  const targetReps = options.reps ?? 5;
  const targetRpe = options.targetRpe ?? 8;
  const count = options.count ?? 2;
  return {
    exerciseId: id,
    name: options.name ?? 'Жим лёжа',
    plannedWeight: weight,
    plannedSetCount: count,
    targetReps,
    targetRpe,
    plannedSets: Array.from({ length: count }, () => ({
      plannedWeight: weight,
      plannedReps: targetReps,
      actualWeight: weight,
      actualReps: targetReps,
      rpe: String(options.rpe ?? 7.5),
      status: 'completed'
    })),
    sets: Array.from({ length: count }, () => ({
      weight,
      reps: targetReps,
      rpe: String(options.rpe ?? 7.5),
      status: 'completed'
    }))
  };
}

test('completing another set restarts the rest timer and keeps a single absolute-time interval', () => {
  const app = createApp();
  app.set('timerTarget', 60);
  const exercise = sampleExercise({
    sets: sampleExercise().sets.map(set => ({ ...set, completed: false }))
  });
  app.set('workoutSession', sampleSession({ exercises: [exercise] }));

  app.call('toggleSet', 0, 0);
  const firstEndAt = app.run('timerEndAt');
  assert.equal(app.intervals.size, 1);

  app.clock.advance(12000);
  app.call('toggleSet', 0, 1);
  assert.equal(app.run('timerEndAt'), app.clock.now + 60000);
  assert.ok(app.run('timerEndAt') > firstEndAt);
  assert.equal(app.run('timerSeconds'), 60);
  assert.equal(app.intervals.size, 1);

  app.call('toggleTimer');
  assert.equal(app.run('timerRunning'), false);
  assert.equal(app.intervals.size, 0);
  app.call('toggleTimer');
  assert.equal(app.intervals.size, 1);
  app.call('resetTimer');
  assert.equal(app.run('timerRunning'), false);
  assert.equal(app.run('timerEndAt'), null);
  assert.equal(app.run('timerSeconds'), 60);

  app.call('restartTimer', -1);
  assert.equal(app.run('timerRunning'), false);
  assert.equal(app.run('timerSeconds'), 0);
  assert.equal(app.run('timerTarget'), 0);

  app.call('restartTimer', 10);
  app.clock.advance(11000);
  app.listeners.find(item => item.name === 'visibilitychange').callback();
  assert.equal(app.run('timerSeconds'), 0);
  assert.equal(app.run('timerRunning'), false);
  assert.equal(app.intervals.size, 0);
});

test('pausing and resuming preserves the configured reset and set-completion duration', () => {
  const app = createApp();
  app.call('setTimer', 90);
  app.call('toggleTimer');
  app.clock.advance(25000);
  app.call('toggleTimer');

  assert.equal(app.run('timerSeconds'), 65);
  assert.equal(app.run('timerTarget'), 90);

  app.call('toggleTimer');
  assert.equal(app.run('timerTarget'), 90);
  assert.equal(app.run('timerEndAt'), app.clock.now + 65000);

  app.set('workoutSession', sampleSession({
    exercises: [sampleExercise({
      sets: [{ weight: 100, reps: 5, completed: false, rpe: '', planIndex: 0 }]
    })]
  }));
  app.call('toggleSet', 0, 0);
  assert.equal(app.run('timerTarget'), 90);
  assert.equal(app.run('timerSeconds'), 90);

  app.call('resetTimer');
  assert.equal(app.run('timerSeconds'), 90);
});

test('active workout saves and restores work sets, warmups, and session metadata', () => {
  const app = createApp();
  app.set('appData', baseData([{ id: 'day-1', name: 'День 1', exercises: [{ id: 'exercise-1', name: 'Присед' }] }]));
  app.set('workoutSession', sampleSession());
  app.set('selectedWorkoutDay', 0);
  assert.equal(app.call('saveWorkoutSession'), true);

  app.set('workoutSession', null);
  app.set('selectedWorkoutDay', null);
  assert.equal(app.call('restoreWorkoutSession'), true);
  const restored = JSON.parse(JSON.stringify(app.run('workoutSession')));
  assert.equal(restored.id, 'session-1');
  assert.equal(restored.programDayId, 'day-1');
  assert.equal(restored.exercises[0].warmupSets[0].weight, 60);
  assert.equal(restored.exercises[0].sets[0].rpe, '8');
});

test('legacy active workouts migrate safely and keep a backup until migrated data is persisted', () => {
  const app = createApp();
  app.set('appData', baseData([{ id: 'day-1', name: 'День 1', exercises: [{ id: 'exercise-1', name: 'Присед' }] }]));
  const legacy = {
    version: 1,
    savedAt: app.clock.now,
    selectedWorkoutDay: 0,
    session: {
      version: 1,
      dayIndex: 0,
      dayName: 'День 1',
      startTime: '2025-01-01T11:00:00.000Z',
      exercises: [{
        exerciseId: 'exercise-1',
        name: 'Присед',
        targetReps: 5,
        targetWeight: 100,
        isBase: true,
        sets: [{ weight: 100, reps: 5 }]
      }]
    }
  };
  app.storage.set('powerlift_session_guest', JSON.stringify(legacy));

  assert.equal(app.call('restoreWorkoutSession'), true);
  const keys = [...app.storage.keys()];
  assert.ok(keys.some(key => key.includes('_migration_')));
  assert.equal(JSON.parse(app.storage.get('powerlift_session_guest')).session.exercises[0].plannedSets.length, 1);
});

test('damaged active workouts are not restored or deleted and are copied to a recovery key', () => {
  const app = createApp();
  const key = 'powerlift_session_guest';
  const raw = JSON.stringify({
    version: 1,
    savedAt: app.clock.now,
    session: {
      version: 1,
      id: 'broken',
      dayIndex: 0,
      dayName: 'День 1',
      startTime: '2025-01-01T11:00:00.000Z',
      exercises: [{
        exerciseId: 'broken',
        name: 'Присед',
        targetWeight: 100,
        targetReps: 2,
        isBase: true,
        plannedSetCount: 1,
        plannedSets: [{ weight: 100, reps: 2 }],
        targetRpe: null,
        warmupSets: [],
        sets: [{ weight: -2, reps: 2, completed: true, rpe: '8', planIndex: 0 }]
      }]
    }
  });
  app.storage.set(key, raw);

  assert.equal(app.call('restoreWorkoutSession'), false);
  assert.equal(app.storage.get(key), raw);
  assert.ok([...app.storage.keys()].some(name => name.includes('_corrupt_')));
  assert.equal(app.run('workoutSession'), null);
});

test('work and warmup input validation rejects empty, invalid, and non-finite values without mutation', () => {
  const app = createApp();
  const session = sampleSession();
  app.set('workoutSession', session);
  app.context.renderWorkoutContent = () => {};
  const original = JSON.stringify(session.exercises[0].sets[0]);

  for (const [field, value] of [['weight', '-1'], ['weight', ''], ['weight', 'Infinity'],
    ['reps', '0'], ['reps', '5.5'], ['rpe', '11'], ['rpe', 'NaN']]) {
    app.call('updateSet', 0, 0, field, value);
    assert.equal(JSON.stringify(app.run('workoutSession').exercises[0].sets[0]), original);
  }

  app.call('updateSet', 0, 0, 'weight', '102.5');
  app.call('updateSet', 0, 0, 'reps', '6');
  app.call('updateSet', 0, 0, 'rpe', '8.5');
  const updated = app.run('workoutSession').exercises[0].sets[0];
  assert.equal(updated.weight, 102.5);
  assert.equal(updated.reps, 6);
  assert.equal(updated.rpe, '8.5');

  const warmup = app.run('workoutSession').exercises[0].warmupSets[0];
  app.call('updateWarmupSet', 0, 0, 'weight', '-5');
  assert.equal(warmup.weight, 60);
  app.call('updateWarmupSet', 0, 0, 'reps', '3.5');
  assert.equal(warmup.reps, 5);
  app.call('updateWarmupSet', 0, 0, 'weight', '40.25');
  assert.equal(warmup.weight, 40.25);
});

test('partial plan completion never recommends an increase', () => {
  const app = createApp();
  const plan = exercisePlan('lift-1');
  app.set('appData', baseData([{ id: 'day-1', name: 'День', exercises: [plan] }]));
  const exercise = completedHistoryExercise('lift-1');
  exercise.plannedSets[1].status = 'skipped';
  exercise.sets = exercise.sets.slice(0, 1);
  const [recommendation] = app.call('getProgressionRecommendations', { exercises: [exercise] });

  assert.equal(recommendation.action, 'hold');
  assert.match(recommendation.reason, /частично/);
  assert.equal(app.run('appData.program[0].exercises[0].fixedWeight'), 100);
});

test('progression uses exercise IDs, target RPE, fixed and percentage loads', () => {
  const app = createApp();
  const firstSameName = exercisePlan('lift-1', { weight: 100 });
  const secondSameName = exercisePlan('lift-2', { weight: 60 });
  const percentage = exercisePlan('lift-percent', { weightMode: 'percent', oneRm: 100, percent: 80, weight: 80, rpe: 9 });
  app.set('appData', baseData([
    { id: 'day-1', name: 'День 1', exercises: [firstSameName, secondSameName] },
    { id: 'day-2', name: 'День 2', exercises: [percentage] }
  ]));

  const increase = app.call('getProgressionRecommendations', {
    exercises: [completedHistoryExercise('lift-2', { weight: 60 })]
  });
  assert.equal(increase[0].action, 'increase');
  app.set('pendingProgressionRecommendations', increase);
  app.call('applyProgression');
  assert.equal(app.run('appData.program[0].exercises[0].fixedWeight'), 100);
  assert.equal(app.run('appData.program[0].exercises[1].fixedWeight'), 62.5);

  const decrease = app.call('getProgressionRecommendations', {
    exercises: [completedHistoryExercise('lift-percent', { weight: 80, rpe: 9 })]
  });
  assert.equal(decrease[0].action, 'decrease');
  app.set('pendingProgressionRecommendations', decrease);
  app.call('applyProgression');
  assert.equal(app.run('calculateExerciseWeight(appData.program[1].exercises[0])'), 77.5);
});

test('finished history keeps the plan and distinguishes completed, partial, and skipped sets', () => {
  const app = createApp();
  app.set('appData', baseData());
  const exercise = sampleExercise({
    plannedSetCount: 3,
    plannedSets: [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }, { weight: 100, reps: 5 }],
    sets: [
      { weight: 100, reps: 5, completed: true, rpe: '8', planIndex: 0 },
      { weight: 95, reps: 3, completed: true, rpe: '9', planIndex: 1 },
      { weight: 100, reps: 5, completed: false, rpe: '', planIndex: 2 }
    ]
  });
  app.set('workoutSession', sampleSession({ exercises: [exercise] }));
  app.context.showWorkoutCompleteModal = () => {};

  app.call('finishWorkout');
  const history = app.run('appData.history[0]');
  assert.equal(history.exercises[0].exerciseId, 'exercise-1');
  assert.equal(history.exercises[0].plannedWeight, 100);
  assert.equal(history.exercises[0].plannedSetCount, 3);
  assert.equal(history.exercises[0].sets.length, 2);
  assert.deepEqual(Array.from(history.exercises[0].plannedSets, set => set.status), ['completed', 'partial', 'skipped']);
  assert.equal(history.exercises[0].plannedSets[1].actualReps, 3);
  assert.ok(Number.isFinite(Date.parse(history.date)));
});

test('HTML escaping covers all special characters and active workout names are rendered as text', () => {
  const app = createApp();
  assert.equal(app.call('escapeHtml', `&<>"'`), '&amp;&lt;&gt;&quot;&#39;');

  const payload = `"><img src=x onerror="alert(1)">`;
  app.set('appData', baseData([{
    id: 'day-1',
    name: payload,
    exercises: [{
      id: 'exercise-1',
      name: payload,
      sets: payload,
      reps: payload,
      fixedWeight: 80,
      increment: payload,
      weightMode: 'fixed'
    }]
  }]));
  app.call('renderProgram');
  assert.doesNotMatch(app.elements.get('programList').children[0].innerHTML, /<img src=x/);
  app.call('openEditExerciseModal', 0, 0);
  assert.doesNotMatch(app.elements.get('modalBody').innerHTML, /<img src=x/);

  app.set('appData', baseData());
  const importedData = {
    ...baseData(),
    profile: {
      ...baseData().profile,
      bodyWeight: payload,
      height: payload,
      records: { squat: payload, bench: 0, deadlift: 0 },
      customRecords: [{ name: payload, weight: payload }]
    },
    history: [{
      date: '2025-01-01T10:00:00.000Z',
      dayName: payload,
      totalReps: payload,
      totalTonnage: 100,
      avgWeight: 100,
      exercises: [{
        name: payload,
        warmupSets: [{ weight: payload, reps: 2 }],
        sets: [{ weight: payload, reps: 3, rpe: payload }]
      }]
    }],
    manualPoints: [{ date: payload, exercise: payload, weight: payload, reps: payload }]
  };
  app.set('appData', importedData);
  app.call('renderHistory');
  assert.doesNotMatch(app.elements.get('historyList').innerHTML, /<img src=x/);
  app.call('renderCalendarDayDetails', '2025-01-01');
  assert.doesNotMatch(app.elements.get('calendarDayDetails').innerHTML, /<img src=x/);
  app.call('renderCustomRecords');
  assert.doesNotMatch(app.elements.get('customRecordsList').innerHTML, /<img src=x/);
  app.call('openProfileModal');
  assert.doesNotMatch(app.elements.get('modalBody').innerHTML, /<img src=x/);
  app.call('openManualPointModal');
  assert.doesNotMatch(app.elements.get('modalBody').innerHTML, /<img src=x/);

  app.set('workoutSession', sampleSession({
    exercises: [sampleExercise({ name: payload })]
  }));
  app.call('renderWorkoutContent');
  const card = app.elements.get('workoutContent').children[0];
  assert.match(card.innerHTML, /&lt;img src=x onerror=/);
  assert.doesNotMatch(card.innerHTML, /<img src=x/);
});

test('plate calculator renders exact loads and explains unreachable targets', () => {
  const app = createApp();
  app.elements.set('plateTargetWeight', createElement());
  app.elements.set('plateResult', createElement());
  app.elements.set('plateError', createElement());
  app.elements.set('plateVisual', createElement());
  app.elements.set('plateList', createElement());
  app.elements.get('plateTargetWeight').value = '100';
  app.call('calculatePlates');

  assert.equal(app.elements.get('plateResult').style.display, 'block');
  assert.match(app.elements.get('plateList').innerHTML, /Итого: 100 кг/);
  assert.match(app.elements.get('plateList').innerHTML, /25 кг × 2 шт/);

  app.elements.get('plateTargetWeight').value = '20';
  app.call('calculatePlates');
  assert.equal(app.elements.get('plateResult').style.display, 'block');
  assert.match(app.elements.get('plateVisual').innerHTML, /bar-visual/);
  assert.doesNotMatch(app.elements.get('plateVisual').innerHTML, /class="plate /);
  assert.match(app.elements.get('plateList').innerHTML, /Итого: 20 кг/);

  app.elements.get('plateTargetWeight').value = '17.5';
  app.call('calculatePlates');
  assert.equal(app.elements.get('plateResult').style.display, 'none');
  assert.equal(app.elements.get('plateError').style.display, 'block');
  assert.match(app.elements.get('plateError').textContent, /меньше веса грифа/);

  app.elements.get('plateTargetWeight').value = '101';
  app.call('calculatePlates');
  assert.equal(app.elements.get('plateResult').style.display, 'none');
  assert.equal(app.elements.get('plateError').style.display, 'block');
  assert.match(app.elements.get('plateError').textContent, /недостижим/);
});
