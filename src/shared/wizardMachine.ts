/**
 * Pure wizard state machine -- no React dependencies.
 *
 * Used only for the start screen (`demoChoice` / `afterKeyClear`), Add account
 * in Settings, and the JustWorks provision-failure fallback (`firstRun`). Auto-provision is owned by `resolvePanelRoute` +
 * the panel session controller, not these steps.
 *
 * State shape: { step: string, ctx: { method, account, mnemonic, upgradeId, visitedPreMethod } }
 *
 * Reducer handles action { type, payload? } plus runtime `options` injected by the hook.
 */

export interface WizardContext {
  method: string | null;
  account: unknown | null;
  mnemonic: string | null;
  upgradeId: string | null;
  visitedPreMethod: boolean;
  /** The user said they already have a key, so creating one is not offered. */
  haveKey?: boolean;
}

/** Where the start screen opens the wizard. */
export type WizardStart = 'easy' | 'haveKey';

export interface WizardState {
  step: string;
  ctx: WizardContext;
}

export interface WizardAction {
  type: string;
  payload?: Record<string, unknown>;
}

export interface WizardOptions {
  initialStep?: string;
  skipLang?: boolean;
  hasAccounts?: boolean;
  hasGeneratedAccount?: boolean;
}

interface TransitionResult {
  step: string;
  ctx?: Partial<WizardContext>;
}

type TransitionHandler = (
  ctx: WizardContext,
  payload: Record<string, unknown>,
  options: WizardOptions
) => TransitionResult | null;

const TRANSITIONS: Record<string, Record<string, TransitionHandler>> = {
  lang: {
    NEXT: (_ctx) => ({ step: 'method', ctx: { visitedPreMethod: true } }),
  },

  method: {
    SELECT: (_ctx, { method }, { hasGeneratedAccount }) => {
      if (method === 'advanced') return { step: 'advanced', ctx: { method: 'advanced' } };
      const step = (method === 'create' && hasGeneratedAccount) ? 'subaccount' : method as string;
      return { step, ctx: { method: method as string } };
    },
    BACK: (ctx, _payload, { initialStep }) =>
      ctx.visitedPreMethod ? { step: initialStep! } : null,
  },

  advanced: {
    SELECT: (_ctx, { method }, { hasGeneratedAccount }) => {
      const step = (method === 'create' && hasGeneratedAccount) ? 'subaccount' : method as string;
      return { step, ctx: { method: method as string } };
    },
    BACK: () => ({ step: 'method' }),
  },

  create: {
    CREATED: (_ctx, { account, mnemonic }) => ({
      step: 'verify',
      ctx: { account: account as unknown, mnemonic: mnemonic as string },
    }),
    BACK: () => ({ step: 'advanced' }),
  },

  easy: {
    CREATED: (_ctx, { account }, { hasAccounts }) => ({
      step: hasAccounts ? 'permCopy' : 'done',
      ctx: { account: account as unknown },
    }),
    NEED_RESTORE: (_ctx, { account }) => ({
      step: 'easyRestore',
      ctx: { account: account as unknown },
    }),
    BACK: () => ({ step: 'method' }),
  },

  easyRestore: {
    RESTORED: (_ctx, { account }) => ({
      step: 'done',
      ctx: { account: account as unknown },
    }),
    BACK: () => ({ step: 'method' }),
  },

  recoveryFile: {
    RESTORED: (_ctx, { account }) => ({
      step: 'done',
      ctx: { account: account as unknown },
    }),
    BACK: () => ({ step: 'method' }),
  },

  credential: {
    CREATED: (_ctx, { account }, { hasAccounts }) => ({
      step: hasAccounts ? 'permCopy' : 'done',
      ctx: { account: account as unknown, method: 'credential' },
    }),
    BACK: () => ({ step: 'method' }),
  },

  subaccount: {
    CREATED: (_ctx, { account }, { hasAccounts }) => ({
      step: hasAccounts ? 'permCopy' : 'done',
      ctx: { account: account as unknown },
    }),
    BACK: () => ({ step: 'advanced' }),
  },

  import: {
    IMPORTED: (_ctx, { account, upgradeId }) => ({
      step: 'password',
      ctx: { account: account as unknown, upgradeId: upgradeId as string },
    }),
    BACK: () => ({ step: 'method' }),
  },

  npub: {
    DONE: (_ctx, { account }, { hasAccounts }) => ({
      step: hasAccounts ? 'permCopy' : 'done',
      ctx: { account: account as unknown },
    }),
    BACK: () => ({ step: 'advanced' }),
  },

  nip46: {
    DONE: (_ctx, { account }) => ({ step: 'password', ctx: { account: account as unknown } }),
    BACK: () => ({ step: 'advanced' }),
  },

  backup: {
    DONE: () => ({ step: 'verify' }),
    BACK: () => ({ step: 'create' }),
  },

  verify: {
    VERIFIED: () => ({ step: 'password' }),
    BACK: () => ({ step: 'create' }),
  },

  password: {
    SET: (_ctx, { upgraded }, { hasAccounts }) => {
      if (upgraded) return { step: 'done' };
      return { step: hasAccounts ? 'permCopy' : 'done' };
    },
    BACK: (ctx) => {
      if (ctx.method === 'create') return { step: 'verify' };
      if (ctx.method === 'import') return { step: 'import' };
      if (ctx.method === 'nip46') return { step: 'nip46' };
      return { step: 'method' };
    },
  },

  permCopy: {
    DONE: () => ({ step: 'done' }),
    BACK: (ctx, _payload, { hasGeneratedAccount }) => {
      if (ctx.method === 'easy' || ctx.method === 'credential') return { step: 'method' };
      if (ctx.method === 'create' && hasGeneratedAccount) return { step: 'subaccount' };
      return { step: 'password' };
    },
  },

  done: {
    // terminal -- no transitions
  },
};

export function createInitialState({ initialStep = 'lang', skipLang = false }: WizardOptions = {}): WizardState {
  const step = skipLang ? 'method' : initialStep;
  return {
    step,
    ctx: {
      method: null,
      account: null,
      mnemonic: null,
      upgradeId: null,
      visitedPreMethod: skipLang,
    },
  };
}

export function reducer(state: WizardState, action: WizardAction, options: WizardOptions = {}): WizardState {
  if (action.type === 'RESET') {
    return createInitialState(options);
  }

  // The start screen already asked for the language, so skip that step.
  if (action.type === 'START') {
    const { ctx } = createInitialState();
    return action.payload?.start === 'haveKey'
      ? { step: 'method', ctx: { ...ctx, haveKey: true } }
      : { step: 'easy', ctx: { ...ctx, method: 'easy' } };
  }

  if (action.type === 'RESTORE' && action.payload) {
    let step = action.payload.step as string;
    // Drop removed follow-suggestions step if a session still points at it.
    if (step === 'followSuggestions') {
      step = options.hasAccounts ? 'permCopy' : 'done';
    }
    return {
      step,
      ctx: action.payload.ctx as unknown as WizardContext,
    };
  }

  const stepTransitions = TRANSITIONS[state.step];
  if (!stepTransitions) return state;

  const handler = stepTransitions[action.type];
  if (!handler) return state;

  const result = handler(state.ctx, action.payload || {}, options);
  if (!result) return state; // guard blocked

  return {
    step: result.step,
    ctx: { ...state.ctx, ...result.ctx },
  };
}
