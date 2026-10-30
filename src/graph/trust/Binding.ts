import { Graph } from ".."


// Node index is unique within the graph. Therefore the i will never be equal to the p.

export class BidirectionalMap<t1, t2> {
    private readonly iToP: Map<t1, t2> = new Map()
    private readonly pToI: Map<t2, t1> = new Map()

    add(i: t1, p: t2) {
        this.iToP.set(i, p)
        this.pToI.set(p, i)
    }

    remove(i: t1, p: t2) {
        this.iToP.delete(i)
        this.pToI.delete(p)
    }

    get(index: t1 | t2) : t2 | t1 | undefined {
        return this.iToP.get(index as t1) ?? this.pToI.get(index as t2) ?? undefined
    }

    getIByP(p: t2) : t1 | undefined {
        return this.pToI.get(p)
    }

    getPByI(i: t1) : t2 | undefined {
        return this.iToP.get(i)
    }
}


export class BindingScoreMap extends Map<number, number> {

    private readonly iIndex: number
    private pVotedIndex: number | undefined = undefined


    constructor(iIndex: number) {
        super()
        this.iIndex = iIndex
    }

    add(pIndex: number) {

        let score = (this.get(pIndex) ?? 0) + 1
        this.set(pIndex, score)

        if (this.pVotedIndex === undefined) {
            this.pVotedIndex = pIndex
            return true
        }

        let pVotedScore = this.get(this.pVotedIndex) ?? 0
        if (pVotedScore <= score) {
            this.pVotedIndex = pIndex
            return true
        }
        return false

    }

    remove(pIndex: number) {
        let score = (this.get(pIndex) ?? 0) - 1
        if (score <= 0) {
            score = 0
            this.set(pIndex, score)
        }

        if (this.pVotedIndex === pIndex) {
            this.pVotedIndex = undefined
            for (const [pIndex, s] of this.entries()) {
                if (s >= score) {
                    this.pVotedIndex = pIndex
                    score = s
                }
            }
        }
    }
    pVoted() : number | undefined {
        return this.pVotedIndex
    }

    votedCount() : number {
        if(this.pVotedIndex === undefined) return 0
        return this.get(this.pVotedIndex) ?? 0
    }
}


export class BindingScores {

    //private readonly targetIndex: number
    private readonly scores: Map<number, BindingScoreMap> = new Map() // iIndex -> pIndex -> score
    private readonly pVoted: Map<number, Map<number, number>> = new Map() // pIndex -> iIndex -> votedCount

    constructor() {
        //this.targetIndex = targetIndex
        
    }

    add(pIndex: number, iIndex: number) {

        let scores = this.scores.get(iIndex)
        if (scores === undefined) {
            scores = new BindingScoreMap(iIndex)
            this.scores.set(iIndex, scores)
        }

        scores.add(pIndex)
        this.updatePVoted(pIndex, iIndex, scores)
    }
    
    remove(pIndex: number, iIndex: number) {
        let score = this.scores.get(iIndex) 
        if (score === undefined) {
            return
        }
        score.remove(pIndex)
        this.updatePVoted(pIndex, iIndex, score)
    }
    
    pByI(iIndex: number) : number | undefined {
        return this.scores.get(iIndex)?.pVoted()
    }

    updatePVoted(pIndex: number, iIndex: number, scores: BindingScoreMap) {
        let pVoted = scores.pVoted()
        let votedCount = scores.votedCount()
        if (pVoted === undefined || votedCount == 0) return

        let iVotedMap = this.pVoted.get(pIndex)
        if (iVotedMap === undefined) {
            iVotedMap = new Map()
            this.pVoted.set(pIndex, iVotedMap)
        }

        let iVotedCount = iVotedMap.get(iIndex) ?? 0
        if (iVotedCount <= votedCount) {
            iVotedMap.set(iIndex, votedCount)
        }
    }
    
}

// Binding map is bedirectional map of binding indices on a degree <number>.

class BindingDegree extends Map<number, BidirectionalMap<number, number>> {

    add(degree: number, i: number, p: number) {
        if (!this.has(degree)) {
            this.set(degree, new BidirectionalMap())
        }
        this.get(degree)?.add(i, p)
    }

    remove(i: number, p: number, degree: number) {
        this.get(degree)?.remove(i, p)
    }

    get(degree: number) : BidirectionalMap<number, number> | undefined {
        return this.get(degree)
    }

    findFirst(nodeIndex: number) : number | undefined {
     
        for (const degree of this.degrees) {
            const binding = this.get(degree)?.get(nodeIndex)
            if (binding) {
                return binding
            }
        }
        return undefined
    }

    get degrees() : number[] {
        return Array.from(this.keys()).sort((a, b) => a - b)
    }
    
}




export class BindingLookup {

    private readonly graph: Graph

    public readonly verified: BidirectionalMap<number, number> = new BidirectionalMap()
    public readonly unverified: BindingDegree = new BindingDegree()

    constructor(graph: Graph) {
        this.graph = graph
    }

    addVerified(i: number, p: number) {
        this.verified.add(i, p)
    }

    removeVerified(i: number, p: number) {
        this.verified.remove(i, p)
    }

    addNode(nodeIndex: number, degree: number) {
        let node = this.graph.nodesList[nodeIndex]
        if (!node) return // should never happen

        for (const bindingIndex of node.bindings ?? []) {
            let binding = this.graph.bindingsList[bindingIndex]
            if (!binding) return // should never happen

            let pIndex = this.graph.nodesIndex.get(binding.boundPubkey!)
            if (pIndex === undefined) return // should never happen

            let iIndex = this.graph.nodesIndex.get(binding.subject!)
            if (iIndex === undefined) return // should never happen
            
            this.unverified.add(degree, iIndex, pIndex)
        }
    }

}