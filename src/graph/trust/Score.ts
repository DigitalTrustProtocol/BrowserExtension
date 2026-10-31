/**
 * Vendored from DigitalTrustProtocol/Trust (src/lib/trust/resolvers/Score.ts).
 */

import { RATING_STATEMENT_KIND } from '../../lib/nostr/kind-32014'
import { trustEdgeValue, type IEdge } from './Edge'
import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-32009'
import { AVATAR_TRUST_KIND } from '../../lib/nostr/kind-32010'

const SIGNER_SCORE_SLOT = 1
const AVATAR_SCORE_SLOT = 2
const RATING_SCORE_SLOT = 3
const SCORE_KIND_STRIDE = 10

type scoreFactoryParams = {
  subjectIndex: number
  degree: number
  kind: number
  /** When false, `add` updates counts and skips the edge-index set. */
  keepEdges: boolean
}

export interface IScore {
  subjectIndex?: number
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
  add(edge: IEdge): boolean
  reset(): void
}

export interface ISignerScore extends IScore {

  trustValue: number
  trust: number
  neutral: number
  distrust: number

  delegated: number // Number of edges that are value 1 and delegated is true
}

export interface IAvatarScore extends ISignerScore {
  delegatedTo?: number // The index of the node that the trust score is delegated to
}

export interface IRatingScore extends IScore {
  ratingValue: number
}

export class Score implements IScore {
  subject?: string
  subjectIndex?: number
  count = 0
  degree = 0
  connected = false
  visited = false
  kind?: number
  //context?: string // Not used
  edges?: Set<number>
  keepEdges: boolean
  incomingEdges?: Map<number, IEdge> 

  constructor(options: scoreFactoryParams) {
    this.subjectIndex = options.subjectIndex
    this.degree = options.degree
    this.kind = options.kind
    this.keepEdges = options.keepEdges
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




export class SignerScore extends Score implements ISignerScore {
  _trustValue = 0
  trust = 0
  neutral = 0
  distrust = 0
  delegated = 0

  get trustValue(): number {
    return this._trustValue
  }
  set trustValue(value: number) {
    this._trustValue = value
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
      if (edge.delegate) this.delegated += 1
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
}

// Avatar score has the same properties as SignerScore, with a different kind.
export class AvatarScore extends SignerScore implements IAvatarScore {
  delegatedTo?: number // The index of the node that the avatar trust score is delegated to

}

export class RatingScore extends Score implements IRatingScore {
  ratingValue = 0

  add(edge: IEdge): boolean {
    if (edge.kind !== RATING_STATEMENT_KIND) return false
    const value = edge.nValue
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

  ensure(
    kind: number,
    nodeIndex: number,
    degree: number,
    keepEdges: boolean = false,
  ): IScore {
    const index = this.getScoreIndex(nodeIndex, kind)
    let score = super.get(index)
    if (!score) {
      score = ScoreFactory(kind, { subjectIndex: nodeIndex, degree, kind, keepEdges })
      this.set(index, score)
    } else if (keepEdges) {
      score.keepEdges = true
    }
    return score
  }

  // Returns the signer score for a given node index, kind 32009.
  getSigner(nodeIndex: number): ISignerScore | undefined {
    const score = this.peek(nodeIndex, TRUST_STATEMENT_KIND)
    if (!score || !(score instanceof SignerScore)) return undefined
    return score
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

export function ScoreFactory(kind: number, options: scoreFactoryParams): IScore {
  switch (kind) {
    case TRUST_STATEMENT_KIND:
      return new SignerScore(options)
    case RATING_STATEMENT_KIND:
      return new RatingScore(options)
    case AVATAR_TRUST_KIND:
      return new AvatarScore(options)
    default:
      throw new Error(`Invalid kind: ${kind}`)
  }
}
