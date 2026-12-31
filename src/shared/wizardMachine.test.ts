import { describe, expect, it } from 'vitest'
import { createInitialState, reducer } from './wizardMachine.ts'

describe('wizardMachine easy path', () => {
  it('SELECT easy moves to easy step', () => {
    const start = createInitialState({ skipLang: true })
    const next = reducer(start, { type: 'SELECT', payload: { method: 'easy' } })
    expect(next.step).toBe('easy')
    expect(next.ctx.method).toBe('easy')
  })

  describe('after a first key', () => {
    const offer = { askMode: true, offerStarters: true }
    const created = { type: 'CREATED', payload: { account: { id: '1' }, mnemonic: 'a b' } }
    const select = (method: string) =>
      reducer(createInitialState({ skipLang: true }), {
        type: 'SELECT',
        payload: { method },
      })
    const set = { type: 'SET', payload: { upgraded: false } }

    it('asks Live or Demo, then whom to start with, and ends', () => {
      const mode = reducer(select('easy'), created, offer)
      expect(mode.step).toBe('mode')
      expect(reducer(mode, { type: 'BACK' }, offer).step).toBe('mode')
      const starter = reducer(mode, { type: 'LIVE' }, offer)
      expect(starter.step).toBe('starter')
      expect(reducer(starter, { type: 'BACK' }, offer).step).toBe('starter')
      expect(reducer(starter, { type: 'DONE' }, offer)).toMatchObject({
        step: 'finished',
        ctx: { account: { id: '1' } },
      })
    })

    it('ends at once in Demo, and in Live when there is nobody to offer', () => {
      const mode = reducer(select('easy'), created, offer)
      expect(reducer(mode, { type: 'DEMO' }, offer).step).toBe('finished')
      expect(reducer(mode, { type: 'LIVE' }, { askMode: true }).step).toBe('finished')
    })

    it('does not ask for Live again when the user came from there', () => {
      expect(reducer(select('easy'), created, { offerStarters: true }).step).toBe('starter')
      expect(reducer(select('easy'), created).step).toBe('finished')
    })

    it('offers people to created and pasted keys', () => {
      const create = reducer(reducer(select('create'), created), { type: 'VERIFIED' })
      const pasted = reducer(select('import'), {
        type: 'IMPORTED',
        payload: { account: { id: '1' } },
      })
      for (const state of [create, pasted]) {
        expect(state.step).toBe('password')
        const mode = reducer(state, set, offer)
        expect(mode.step).toBe('mode')
        expect(reducer(mode, { type: 'LIVE' }, offer).step).toBe('starter')
      }
    })

    it('offers nobody to a restored or watch-only key', () => {
      const restored = { type: 'RESTORED', payload: { account: { id: '1' } } }
      const lost = reducer(select('easy'), { type: 'NEED_RESTORE', payload: {} })
      for (const mode of [
        reducer(select('recoveryFile'), restored, offer),
        reducer(lost, restored, offer),
        reducer(select('credential'), created, offer),
        reducer(select('npub'), { type: 'DONE', payload: {} }, offer),
      ]) {
        expect(mode.step).toBe('mode')
        expect(reducer(mode, { type: 'LIVE' }, offer).step).toBe('finished')
      }
    })

    it('asks nothing more when a key is added to others', () => {
      const added = { ...offer, hasAccounts: true }
      expect(reducer(select('easy'), created, added).step).toBe('permCopy')
      expect(
        reducer(select('recoveryFile'), { type: 'RESTORED', payload: {} }, added).step,
      ).toBe('done')
    })

    it('can open on the people alone, for a key that is here already', () => {
      const later = reducer(createInitialState(), {
        type: 'START',
        payload: { start: 'starter' },
      })
      expect(later.step).toBe('starter')
      expect(reducer(later, { type: 'DONE' }, { hasAccounts: true }).step).toBe('finished')
    })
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

  it('a recovery file asks for nothing else, also with keys already here', () => {
    for (const hasAccounts of [false, true]) {
      let state = createInitialState({ skipLang: true, hasAccounts })
      state = reducer(state, { type: 'SELECT', payload: { method: 'recoveryFile' } }, { hasAccounts })
      expect(state.step).toBe('recoveryFile')
      expect(reducer(state, { type: 'BACK' }, { hasAccounts }).step).toBe('method')
      state = reducer(state, { type: 'RESTORED', payload: { account: { id: '1' } } }, { hasAccounts })
      expect(state.step).toBe(hasAccounts ? 'done' : 'finished')
    }
  })

  it('easy NEED_RESTORE then RESTORED finishes', () => {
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
    expect(state.step).toBe('finished')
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

  it('goes on with the words of a key that is not stored yet, unless a new one is asked for', () => {
    const made = { type: 'CREATED', payload: { account: { id: '1' }, mnemonic: 'a b' } }
    let state = createInitialState({ skipLang: true })
    for (const method of ['advanced', 'create']) {
      state = reducer(state, { type: 'SELECT', payload: { method } })
    }
    const start = (from: typeof state, how: string) =>
      reducer(from, { type: 'START', payload: { start: how } })
    expect(start(state, 'haveKey')).toBe(state)
    const verify = reducer(state, made)
    expect(start(verify, 'haveKey')).toBe(verify)
    expect(start(verify, 'easy')).toMatchObject({ step: 'easy', ctx: { mnemonic: null } })
    // Another unfinished way in is not resumed: the choice is asked for again.
    const pasting = reducer(createInitialState({ skipLang: true }), {
      type: 'SELECT',
      payload: { method: 'import' },
    })
    expect(start(pasting, 'haveKey').step).toBe('method')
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

  it('password SET after create finishes', () => {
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
    expect(state.step).toBe('finished')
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
