import { Graph } from "./Graph"
import { IBindingEvent } from "./types"



class Link {
    pIndex: number
    iIndex: number
    votedCount: number
    authorIndex: number | undefined
    degree: number

    constructor(pIndex: number, iIndex: number, authorIndex: number | undefined, degree: number) {
        this.pIndex = pIndex
        this.iIndex = iIndex
        this.votedCount = 1
        this.authorIndex = authorIndex
        this.degree = degree
    }

    equals(other: Link) : boolean {
        return this.pIndex === other.pIndex && this.iIndex === other.iIndex
    }

}


class LinkMap extends Map<number, Link> {
    /** Highest vote first. Each map has its own list, so the shared Link has no chain pointers. */
    list: Link[] = []
    /** First slot of `list`. */
    top: Link | undefined


    add(index: number, link: Link) {
        this.set(index, link)
        this.list.push(link)
        this.order(link)
    }

    order(link: Link) {
        let index = this.list.indexOf(link)
        while (index > 0) {
            let previous = this.list[index - 1]
            if (previous === undefined || previous.votedCount >= link.votedCount) break
            this.list[index - 1] = link
            this.list[index] = previous
            index--
        }
        this.top = this.list[0]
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

export class BindingGraph {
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
            this.addBinding(binding, degree, degreeMap)
        }
    }

    addBinding(binding: IBindingEvent, degree: number, degreeMap: DegreeMap | undefined) {
        if(degreeMap === undefined) degreeMap = this.ensureDegreeMap(degree)
        
        let pIndex = this.graph.nodesIndex.get(binding.boundPubkey!)
        if (pIndex === undefined) return // should never happen

        let iIndex = this.graph.nodesIndex.get(binding.subject!)
        if (iIndex === undefined) return // should never happen

        let authorIndex = this.graph.nodesIndex.get(binding.pubkey!) // author pubkey

        // Make sure we don't add bindings to nodes that have already been visited with a lower binding degree than the current degree
        if(this.lowerDegreeVisited(iIndex, degree)) return

        // no need to set visited for pIndex, as one p can have multiple i's
        this.setVisited(iIndex, degree)

        degreeMap.addLink(pIndex, iIndex, authorIndex, degree)

    }

    find(iIndex: number) : Link | undefined {
        let degree = this.visited.get(iIndex)   
        if(degree === undefined) return undefined // No binding for this iIndex

        let degreeMap = this.degreeMap[degree]

        let iLinkMap = degreeMap.i.get(iIndex)
        if(!iLinkMap) return undefined // No link for this iIndex

        return iLinkMap.top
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
