import { Graph } from "./Graph"
import { IBindingEvent } from "./types"



export class Link {
    pIndex: number
    iIndex: number
    votedCount: number
    authorIndex: number | undefined
    /** Every author recorded on this pair at this degree. */
    authorIndexes: number[]
    degree: number
    /** Identity-link signer who also has a kind 32011 for this avatar. */
    verified = false

    constructor(pIndex: number, iIndex: number, authorIndex: number | undefined, degree: number) {
        this.pIndex = pIndex
        this.iIndex = iIndex
        this.votedCount = 1
        this.authorIndex = authorIndex
        this.authorIndexes = authorIndex === undefined ? [] : [authorIndex]
        this.degree = degree
    }

    equals(other: Link) : boolean {
        return this.pIndex === other.pIndex && this.iIndex === other.iIndex
    }

}


class LinkMap extends Map<number, Link> {
    /** Strictly highest vote. A tie leaves this unset. */
    top: Link | undefined
    highest = 0

    add(index: number, link: Link) {
        this.set(index, link)
        this.order(link)
    }

    order(link: Link) {
        if (link.votedCount > this.highest) {
            this.top = link
            this.highest = link.votedCount
            return
        }
        if (link.votedCount === this.highest && link !== this.top) {
            this.top = undefined
        }
    }


}

class DegreeMap {

    p: Map<number, LinkMap>  // pIndex -> iIndex -> Link
    i: Map<number, LinkMap>  // iIndex -> pIndex -> Link

    constructor() {
        this.p = new Map()
        this.i = new Map()
    }



    addLink(pIndex: number, iIndex: number, issuerIndex : number | undefined, degree : number) {
        let pLinks = this.ensurePlinkMap(pIndex)
        let iLinks = this.ensureIlinkMap(iIndex)

        let link = pLinks.get(iIndex) // Getting the link from the pIndex map or iIndex map is the same link.
        if(!link) {
            link = new Link(pIndex, iIndex, issuerIndex, degree)
            pLinks.add(iIndex, link)
            iLinks.add(pIndex, link)
        } else {
            link.votedCount++
            if (issuerIndex !== undefined && !link.authorIndexes.includes(issuerIndex)) {
                link.authorIndexes.push(issuerIndex)
            }
            pLinks.order(link)
            iLinks.order(link)
        }
    }


    ensurePlinkMap(pIndex: number) : LinkMap {
        let links = this.p.get(pIndex)
        if (!links) {
            links = new LinkMap()
            this.p.set(pIndex, links)
        }
        return links
    }

    ensureIlinkMap(iIndex: number) : LinkMap {
        let links = this.i.get(iIndex)
        if (!links) {
            links = new LinkMap()
            this.i.set(iIndex, links)
        }
        return links
    }
}

export class Bindings {
    degreeMap: DegreeMap[]

    graph: Graph

    visited: Map<number, number>


    constructor(graph: Graph) {
        this.graph = graph
        this.degreeMap = []
        this.visited = new Map()
    }


    addNode(nodeIndex: number, degree: number) {

        let node = this.graph.nodesList[nodeIndex]
        if (!node) return // should never happen
        
        let degreeMap = this.ensureDegreeMap(degree)

        for (const bindingIndex of node.bindings ?? []) {
            let binding = this.graph.bindingsList[bindingIndex]
            if (!binding) continue // should never happen, but just in case
            this.add(binding, degree, degreeMap)
        }
    }

    add(binding: IBindingEvent, degree: number, degreeMap: DegreeMap | undefined) {
        if(degreeMap === undefined) degreeMap = this.ensureDegreeMap(degree)

        let iIndex = this.graph.nodesIndex.get(binding.i)
        if (iIndex === undefined) return // should never happen
    
        // Make sure we don't add bindings to nodes that have already been visited with a lower binding degree than the current degree
        if(this.lowerDegreeVisited(iIndex, degree)) return

        // no need to set visited for pIndex, as one p can have multiple i's
        this.setVisited(iIndex, degree)

        let pIndex = this.graph.nodesIndex.get(binding.p)
        if (pIndex === undefined) return // should never happen

        let authorIndex = this.graph.nodesIndex.get(binding.pubkey!) // author pubkey
        if(authorIndex === undefined) return // should never happen

        degreeMap.addLink(pIndex, iIndex, authorIndex, degree)
    }

    findSigner(iIndex: number) : Link | undefined {
        const identity = this.identitySigner(iIndex)
        if (identity) return identity

        let degree = this.visited.get(iIndex)
        if(degree === undefined) return undefined // No binding for this iIndex

        let degreeMap = this.degreeMap[degree]
        if (!degreeMap) return undefined

        let iLinkMap = degreeMap.i.get(iIndex)
        if(!iLinkMap) return undefined // No link for this iIndex

        return iLinkMap.top
    }

    /**
     * Every pair the walk recorded for this avatar, including when the
     * identity-link pair is the one in use.
     */
    recorded(iIndex: number): Link[] {
        const seen = new Set<Link>()
        const links: Link[] = []
        for (const degreeMap of this.degreeMap) {
            const map = degreeMap?.i.get(iIndex)
            if (!map) continue
            for (const link of map.values()) {
                if (seen.has(link)) continue
                seen.add(link)
                links.push(link)
            }
        }
        return links
    }

    /** Avatars this signer was bound to by authors the walk visited. */
    recordedAvatars(pIndex: number): Link[] {
        const seen = new Set<Link>()
        const links: Link[] = []
        for (const degreeMap of this.degreeMap) {
            const map = degreeMap?.p.get(pIndex)
            if (!map) continue
            for (const link of map.values()) {
                if (seen.has(link)) continue
                seen.add(link)
                links.push(link)
            }
        }
        return links
    }

    /**
     * Kind 32011 claims still contesting this avatar.
     * Empty when the identity-link pair is verified: those other bindings are ignored.
     */
    claims(iIndex: number) : Link[] {
        if (this.identityVerified(iIndex)) return []

        let degree = this.visited.get(iIndex)
        if (degree === undefined) return []
        let links = this.degreeMap[degree]?.i.get(iIndex)
        if (!links) return []
        return [...links.values()]
    }

    /** Identity link is set, and that signer has an active kind 32011 for this avatar. */
    identityVerified(iIndex: number) : boolean {
        const pubkey = this.graph.identityLinkFor(iIndex)
        if (!pubkey) return false
        const subject = this.avatarSubject(iIndex)
        if (!subject) return false
        return this.graph.authorBindsAvatar(pubkey, subject)
    }

    identitySigner(iIndex: number) : Link | undefined {
        const pubkey = this.graph.identityLinkFor(iIndex)
        if (!pubkey) return undefined
        const pNode = this.graph.addNode(pubkey, 'p')
        const verified = this.identityVerified(iIndex)
        const link = new Link(
            pNode.index,
            iIndex,
            verified ? pNode.index : undefined,
            0,
        )
        link.verified = verified
        return link
    }

    avatarSubject(iIndex: number) : string | undefined {
        const node = this.graph.nodesList[iIndex]
        if (!node) return undefined
        if (this.graph.identityLinks.has(node.id)) return node.id
        for (const subject of this.graph.identityLinks.keys()) {
            if (this.graph.nodesIndex.get(subject) === iIndex) return subject
        }
        return node.type === 'i' ? node.id : undefined
    }


    findAvatars(pIndex: number) : Link[] {
        let avatars = []
        let degreeIndex = 0
        while(degreeIndex < this.degreeMap.length) {
            let degreeMap = this.degreeMap[degreeIndex]
            let pLinkMap = degreeMap.p.get(pIndex)
            avatars.push(...(pLinkMap?.values() ?? []))
            degreeIndex++
        }
        return avatars 
    }


    // without using the visited map
    findInDegreeMap(iIndex: number) : LinkMap | undefined {
        let degreeIndex = 0
        while(degreeIndex < this.degreeMap.length) {
            let iLinkMap = this.degreeMap[degreeIndex].i.get(iIndex)
            if(iLinkMap !== undefined) return iLinkMap
            degreeIndex++
        }
        return undefined // No link map for this iIndex
    }

    lowerDegreeVisited(index: number, degree: number) : boolean {
        return this.visited.has(index) && (this.visited.get(index) ?? 0) < degree 
    }

    setVisited(index: number, degree: number) {
        this.visited.set(index, degree)
    }

    ensureDegreeMap(degree: number) : DegreeMap {
        while(this.degreeMap.length <= degree) {
            this.degreeMap.push(new DegreeMap())
        }
        return this.degreeMap[degree]
    }
}
