/**
 * Vendored from DigitalTrustProtocol/Trust (src/lib/trust/resolvers/Score.ts).
 */

import { RATING_STATEMENT_KIND } from '../../lib/nostr/kind-37914'
import { currentStatement, ratingEdgeScore, trustEdgeValue, type IEdge } from './Edge'
import { TRUST_STATEMENT_KIND } from '../../lib/nostr/kind-37909'
import { AVATAR_TRUST_KIND } from '../../lib/nostr/kind-37910'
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
  /** The walk followed this node's own statements. `visited` is also set on a refused node. */
  expanded: boolean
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
  /** Hop edges in the order the walk met them, one per author. */
  votes?: IEdge[]
  addVote(edge: IEdge): void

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
  /** The walk went through this avatar to its signer. */
  leads: boolean

  leadsTo(signer: ISignerScore, threshold: number): boolean
  /** The person is trusted enough, with or without `delegate`. */
  speaksAs(signer: ISignerScore, threshold: number): boolean
  /** People who trust this person, by the avatar or by the signer. */
  trustersWith(signer: ISignerScore): number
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
  expanded = false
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
  trustValue = 0
  trust = 0
  neutral = 0
  distrust = 0
  delegated = 0
  votes?: IEdge[]

  addVote(edge: IEdge): void {
    if (this.votes) this.votes.push(edge)
    else this.votes = [edge]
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
    this.delegated = 0
    super.reset()
  }

  meetsThreshold(threshold: number): boolean {
    return meetsShare(this.trust, this.distrust, threshold)
  }
}

/** Share of trust among trust and distrust. Neutral is not scored. */
function meetsShare(trust: number, distrust: number, threshold: number): boolean {
  return Math.round((trust * 100) / (trust + distrust)) >= threshold
}

export class SignerScore extends TrustScore implements ISignerScore {
  avatars?: Set<Link> // Set of links to Avatars that are delegated to this Signer
  bindings: BindingSignerMap = new BindingSignerMap()



}

/**
 * Statements about one avatar. Its counts are its own: the signer's are never
 * added to them. `leadsTo` is where the two are read as one person.
 */
export class AvatarScore extends TrustScore implements IAvatarScore {
  signerLink: Link | undefined // The link to a Signer
  signerScore: ISignerScore | undefined // The score of the Signer
  leads = false

  bindings: BindingAvatarMap = new BindingAvatarMap()

  /**
   * Whether the walk may go through this avatar to its signer. Each author has
   * one vote: the current of their statements about the avatar and the signer.
   * A statement about the avatar never reopens a signer that the same author
   * distrusts. Authors who met the signer at another degree have no vote here.
   */
  leadsTo(signer: ISignerScore, threshold: number): boolean {
    const { trust, distrust, delegated } = this.personVotes(signer)
    return delegated > 0 && meetsShare(trust, distrust, threshold)
  }

  speaksAs(signer: ISignerScore, threshold: number): boolean {
    const { trust, distrust } = this.personVotes(signer)
    return meetsShare(trust, distrust, threshold)
  }

  trustersWith(signer: ISignerScore): number {
    return this.personVotes(signer).trust
  }

  private personVotes(signer: ISignerScore): { trust: number; distrust: number; delegated: number } {
    const votes = new Map<string, IEdge>()
    for (const edge of this.votes ?? []) votes.set(edge.pubkey, edge)
    if (signer.degree === this.degree) {
      for (const edge of signer.votes ?? []) {
        const current =
          trustEdgeValue(edge) === -1
            ? edge
            : currentStatement(votes.get(edge.pubkey), edge)
        votes.set(edge.pubkey, current ?? edge)
      }
    }
    let trust = 0
    let distrust = 0
    let delegated = 0
    for (const edge of votes.values()) {
      const value = trustEdgeValue(edge)
      if (value === 1) {
        trust += 1
        if (edge.delegated) delegated += 1
      } else if (value === -1) {
        distrust += 1
      }
    }
    return { trust, distrust, delegated }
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

  // Returns the signer score for a given node index, kind 37909.
  getSigner(nodeIndex: number): ISignerScore | undefined {
    const score = this.peek(nodeIndex, TRUST_STATEMENT_KIND)
    if (!score || !(score instanceof SignerScore)) return undefined
    return score
  }

  getAvatar(nodeIndex: number): IAvatarScore | undefined {
    const score = this.peek(nodeIndex, AVATAR_TRUST_KIND)
    if (!score || !(score instanceof AvatarScore)) return undefined
    return score
  }

  // Returns the rating score for a given node index, as score object based on the RATING kind 37914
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
