import { describe, expect, it } from 'vitest'
import { createInitialState, reducer } from './wizardMachine.ts'

describe('wizardMachine easy path', () => {
  it('SELECT easy moves to easy step', () => {
    const start = createInitialState({ skipLang: true })
    const next = reducer(start, { type: 'SELECT', payload: { method: 'easy' } })
    expect(next.step).toBe('easy')
    expect(next.ctx.method).toBe('easy')
  })

  it('easy CREATED goes to done', () => {
    let state = createInitialState({ skipLang: true })
    state = reducer(state, { type: 'SELECT', payload: { method: 'easy' } })
    state = reducer(state, {
      type: 'CREATED',
      payload: { account: { id: '1', type: 'generated', pubkey: 'aa' } },
    })
    expect(state.step).toBe('done')
  })

  it('easy CREATED with existing accounts goes to permCopy', () => {
    let state = createInitialState({ skipLang: true, hasAccounts: true })
    state = reducer(state, { type: 'SELECT', payload: { method: 'easy' } }, { hasAccounts: true })
    state = reducer(
      state,
      {
        type: 'CREATED',
        payload: { account: { id: '1', type: 'generated', pubkey: 'aa' } },
      },
      { hasAccounts: true },
    )
    expect(state.step).toBe('permCopy')
  })

  it('a recovery file goes straight to done, also with keys already here', () => {
    for (const hasAccounts of [false, true]) {
      let state = createInitialState({ skipLang: true, hasAccounts })
      state = reducer(state, { type: 'SELECT', payload: { method: 'recoveryFile' } }, { hasAccounts })
      expect(state.step).toBe('recoveryFile')
      expect(reducer(state, { type: 'BACK' }, { hasAccounts }).step).toBe('method')
      state = reducer(state, { type: 'RESTORED', payload: { account: { id: '1' } } }, { hasAccounts })
      expect(state.step).toBe('done')
    }
  })

  it('easy NEED_RESTORE then RESTORED goes to done', () => {
    let state = createInitialState({ skipLang: true })
    state = reducer(state, { type: 'SELECT', payload: { method: 'easy' } })
    state = reducer(state, {
      type: 'NEED_RESTORE',
      payload: { account: { pubkey: 'aa'.repeat(32), type: 'generated' } },
    })
    expect(state.step).toBe('easyRestore')
    state = reducer(state, {
      type: 'RESTORED',
      payload: { account: { id: '1', type: 'generated', pubkey: 'aa'.repeat(32) } },
    })
    expect(state.step).toBe('done')
  })

  it('the start screen opens the wizard past the language step', () => {
    const create = reducer(createInitialState(), {
      type: 'START',
      payload: { start: 'easy' },
    })
    expect(create.step).toBe('easy')
    expect(reducer(create, { type: 'BACK' }).step).toBe('method')

    const haveKey = reducer(create, {
      type: 'START',
      payload: { start: 'haveKey' },
    })
    expect(haveKey).toMatchObject({ step: 'method', ctx: { haveKey: true } })
    const paste = reducer(haveKey, {
      type: 'SELECT',
      payload: { method: 'import' },
    })
    expect(paste.step).toBe('import')
    expect(reducer(paste, { type: 'BACK' })).toMatchObject({
      step: 'method',
      ctx: { haveKey: true },
    })
  })

  it('Advanced create path goes through advanced pane', () => {
    let state = createInitialState({ skipLang: true })
    state = reducer(state, { type: 'SELECT', payload: { method: 'advanced' } })
    expect(state.step).toBe('advanced')
    state = reducer(state, { type: 'SELECT', payload: { method: 'create' } })
    expect(state.step).toBe('create')
    state = reducer(state, {
      type: 'CREATED',
      payload: { account: { id: '1' }, mnemonic: 'alpha beta' },
    })
    expect(state.step).toBe('verify')
    state = reducer(state, { type: 'BACK' })
    // verify BACK → create; create BACK → advanced
    expect(state.step).toBe('create')
    state = reducer(state, { type: 'BACK' })
    expect(state.step).toBe('advanced')
  })

  it('password SET after create goes to done', () => {
    let state = createInitialState({ skipLang: true })
    state = reducer(state, { type: 'SELECT', payload: { method: 'advanced' } })
    state = reducer(state, { type: 'SELECT', payload: { method: 'create' } })
    state = reducer(state, {
      type: 'CREATED',
      payload: { account: { id: '1' }, mnemonic: 'alpha beta' },
    })
    state = reducer(state, { type: 'VERIFIED' })
    expect(state.step).toBe('password')
    state = reducer(state, { type: 'SET', payload: { upgraded: false } })
    expect(state.step).toBe('done')
  })

  it('RESTORE remaps removed followSuggestions step', () => {
    const state = reducer(
      createInitialState({ skipLang: true }),
      {
        type: 'RESTORE',
        payload: {
          step: 'followSuggestions',
          ctx: {
            method: 'create',
            account: { id: '1' },
            mnemonic: null,
            upgradeId: null,
            visitedPreMethod: true,
          },
        },
      },
    )
    expect(state.step).toBe('done')
  })
})
