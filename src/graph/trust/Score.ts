/**
 * Vendored from DigitalTrustProtocol/Trust (src/lib/trust/resolvers/Score.ts).
 */

import { RATING_STATEMENT_KIND } from '../../lib/nostr/kind-32014'
import { ratingEdgeScore, trustEdgeValue, type IEdge } from './Edge'
import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../../lib/nostr/kind-32010'
import { Link } from './Bindings'
import { BindingAvatarMap, BindingSignerMap } from './BindingScore'

const SIGNER_SCORE_SLOT = 1
const AVATAR_SCORE_SLOT = 2
const RATING_SCORE_SLOT = 3
const SCORE_KIND_STRIDE = 10

type scoreFactoryParams = {
  nodeIndex: number
  degree: number
  kind: number
  /** When false, `add` updates counts and skips the edge-index set. */
  keepEdges: boolean
}

export interface IScore {
  subjectIndex: number
  subject?: string
  count: number
  degree: number
  connected: boolean
  visited: boolean
  edges?: Set<number>
  kind?: number
  /** False on hop scores unless the caller asked for a path. */
  keepEdges: boolean
  incomingEdges?: Map<number, IEdge>  
  circle?: Set<number>
  add(edge: IEdge): boolean
  reset(): void
}

export interface ITrustScore extends IScore {
  trustValue: number
  trust: number
  neutral: number
  distrust: number

  delegated: number // Number of edges that are value 1 and delegated is true

  meetsThreshold(threshold: number): boolean
}

export interface ISignerScore extends ITrustScore {
  avatars?: Set<Link> // Set of links to Avatars that are delegated to this Signer
  bindings: BindingSignerMap
}

export interface IAvatarScore extends ITrustScore {
  signerLink: Link | undefined // The link to a Signer 
  signerScore: ISignerScore | undefined // The score of the Signer
  bindings: BindingAvatarMap

  meetsThreshold(threshold: number): boolean
}

export interface IRatingScore extends IScore {
  ratingValue: number
}

export class Score implements IScore {
  subject?: string
  subjectIndex: number
  count = 0
  _degree = 0
  connected = false
  visited = false
  kind?: number
  //context?: string // Not used
  edges?: Set<number>
  keepEdges: boolean
  incomingEdges?: Map<number, IEdge> 
  /** Edges of the asker's direct trustees, when the asker answered itself. */
  circle?: Set<number>

  constructor(options: scoreFactoryParams) {
    this.subjectIndex = options.nodeIndex
    this.degree = options.degree
    this.kind = options.kind
    this.keepEdges = options.keepEdges
  }

  get degree() : number {
    return this._degree
  }
  set degree(value: number) {
    this._degree = value
  }



  add(edge: IEdge): boolean {
    const index = edge.index
    if (index === undefined) return false // The edge index is missing, this should never happen
    if (this.keepEdges) {
      if (!this.edges) this.edges = new Set()
      if (this.edges.has(index)) return false
      this.edges.add(index)
    }

    return true
  }

  reset(): void {
    this.edges = undefined
    this.degree = 0
    this.count = 0
  }
}




class TrustScore extends Score implements ITrustScore {
  _trustValue = 0
  _trust = 0
  neutral = 0
  _distrust = 0
  _delegated = 0

  get trustValue(): number {
    return this._trustValue
  }
  set trustValue(value: number) {
    this._trustValue = value
  }

  get trust() : number {
    return this._trust
  }

  set trust(value: number) {
    this._trust = value
  }

  get distrust() : number {
    return this._distrust
  }
  set distrust(value: number) {
    this._distrust = value
  }

  get delegated() : number {
    return this._delegated
  }
  set delegated(value: number) {
    this._delegated = value
  }

  add(edge: IEdge): boolean {
    if (edge.kind !== TRUST_STATEMENT_KIND && edge.kind !== AVATAR_TRUST_KIND) return false
    const value = trustEdgeValue(edge)
    if (value === undefined) return false // The edge value is missing, tombstone
    if(!super.add(edge)) return false

    if (value === 0) {
        this.neutral += 1 
        return true
    }

    this.count += 1
    this.trustValue += value
    if (value === 1) {
      this.trust += 1
      if (edge.delegated) this.delegated += 1
    } else {
      this.distrust += 1
    }

    return true
  }

  reset(): void {
    this.neutral = 0
    this.distrust = 0
    this.trust = 0
    this.trustValue = 0
    super.reset()
  }

  meetsThreshold(threshold: number): boolean {
    const scored = this._trust + this._distrust // this.neutral is not scored
    const value =  Math.round((this._trust * 100) / scored);
    return value >= threshold
  }
}

export class SignerScore extends TrustScore implements ISignerScore {
  avatars?: Set<Link> // Set of links to Avatars that are delegated to this Signer
  bindings: BindingSignerMap = new BindingSignerMap()



}

// Avatar score has the same properties as SignerScore, with a different kind.
export class AvatarScore extends TrustScore implements ITrustScore {
  signerLink: Link | undefined // The link to a Signer 
  signerScore: ISignerScore | undefined // The score of the Signer

  bindings: BindingAvatarMap = new BindingAvatarMap()
  
  get trust() : number {
    if (!this.signerScore) return this._trust
    return this.signerScore.trust + this._trust
  }
  set trust(value: number) {
    this._trust = value
  }

  get distrust() : number {
    if (!this.signerScore) return this._distrust
    return this.signerScore.distrust + this._distrust
  }
  set distrust(value: number) {
    this._distrust = value
  }

  get delegated() : number {
    if (!this.signerScore) return this._delegated
    return this.signerScore.delegated + this._delegated
  }
  set delegated(value: number) {
    this._delegated = value
  }

  get degree(): number {
    // `this.degree` is this getter. Read the stored hop so a signer link cannot recurse.
    if (!this.signerScore) return this._degree
    return Math.min(this._degree, this.signerScore.degree)
  }
  set degree(value: number) {
    this._degree = value
  }

  meetsThreshold(threshold: number): boolean {
    if (!this.signerScore) return super.meetsThreshold(threshold)
    const scored = this._trust + this.signerScore.trust + this.distrust + this.signerScore.distrust // this.neutral is not scored
    const value =  Math.round(((this._trust + this.signerScore.trust) * 100) / scored);
    return value >= threshold
  }
}

export class RatingScore extends Score implements IRatingScore {
  ratingValue = 0

  add(edge: IEdge): boolean {
    if (edge.kind !== RATING_STATEMENT_KIND) return false
    const value = ratingEdgeScore(edge)
    if (value === undefined) return false
    if(!super.add(edge)) return false

    this.count += 1
    this.ratingValue += value
    
    return true
  }

  reset(): void {
    this.ratingValue = 0
    super.reset()
  }
}

export class IndexScoreMap extends Map<number, IScore> {
  getScoreIndex(subjectIndex: number, kind: number): number {
    switch (kind) {
      case TRUST_STATEMENT_KIND:
        return subjectIndex * SCORE_KIND_STRIDE + SIGNER_SCORE_SLOT
      case AVATAR_TRUST_KIND:
        return subjectIndex * SCORE_KIND_STRIDE + AVATAR_SCORE_SLOT
      case RATING_STATEMENT_KIND:
        return subjectIndex * SCORE_KIND_STRIDE + RATING_SCORE_SLOT
      default:
        throw new Error(`Invalid kind: ${kind}`)
    }
  }

  peek(
    nodeIndex: number,
    kind: number = TRUST_STATEMENT_KIND,
  ): IScore | undefined {
    return super.get(this.getScoreIndex(nodeIndex, kind))
  }

  getOrCreate(params: scoreFactoryParams): IScore {
    const index = this.getScoreIndex(params.nodeIndex, params.kind)
    let score = super.get(index)
    if (!score) {
      score = ScoreFactory(params)
      this.set(index, score)
    }
    return score as IScore
  }

  // Returns the signer score for a given node index, kind 32009.
  getSigner(nodeIndex: number): ISignerScore | undefined {
    const score = this.peek(nodeIndex, TRUST_STATEMENT_KIND)
    if (!score || !(score instanceof SignerScore)) return undefined
    return score
  }

  getAvatar(nodeIndex: number): IAvatarScore | undefined {
    const score = this.peek(nodeIndex, AVATAR_TRUST_KIND)
    if (!score || !(score instanceof AvatarScore)) return undefined
    return score as unknown as IAvatarScore  
  }

  // Returns the rating score for a given node index, as score object based on the RATING kind 32014
  getRating(nodeIndex: number): IRatingScore | undefined {
    const score = this.peek(nodeIndex, RATING_STATEMENT_KIND)
    if (!score || !(score instanceof RatingScore)) return undefined
    return score
  }

  getScore<T extends IScore>(nodeIndex: number, kind: number): T | undefined {
    return super.get(this.getScoreIndex(nodeIndex, kind)) as T | undefined
  }
}

export function ScoreFactory(params: scoreFactoryParams): ISignerScore | IRatingScore | IAvatarScore {
  const {kind} = params
  switch (kind) {
    case TRUST_STATEMENT_KIND:
      return new SignerScore(params)
    case RATING_STATEMENT_KIND:
      return new RatingScore(params)
    case AVATAR_TRUST_KIND:
      return new AvatarScore(params)
    default:
      throw new Error(`Invalid kind: ${kind}`)
  }
}
