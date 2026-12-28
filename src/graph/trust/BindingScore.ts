export interface IBinding {
    pIndex: number
    iIndex: number
    votedCount: number
    authorIndexes: Set<number>
    degree: number
    verified: boolean
}

export interface IBindingMap {
    addBinding(binding: Binding): void
}


export class Binding implements IBinding {
    pIndex: number
    iIndex: number
    votedCount: number
    // authorIndex: number | undefined
    /** Every author recorded on this pair at this degree. */
    authorIndexes: Set<number>
    degree: number
    /** Identity-link signer who also has a kind 37911 for this avatar. */
    verified = false

    constructor(pIndex: number, iIndex: number, authorIndex: number | undefined, degree: number) {
        this.pIndex = pIndex
        this.iIndex = iIndex
        this.votedCount = 1
        //this.authorIndex = authorIndex
        this.authorIndexes = authorIndex === undefined ? new Set() : new Set([authorIndex])
        this.degree = degree
    }

    equals(other: Binding) : boolean {
        return this.pIndex === other.pIndex && this.iIndex === other.iIndex
    }

}

// Keeps track of the highest voted binding for each iIndex = Avatar Subject
// iIndex -> BindingMap
// 
export class BindingAvatarMap extends Map<number, Binding> implements IBindingMap {

    top: Binding | undefined
    highest = 0


    add(iIndex: number, pIndex: number, issuerIndex: number | undefined, degree: number) {
        let binding = this.get(iIndex)
        if(!binding) {
            binding = new Binding(pIndex, iIndex, issuerIndex, degree)
            this.set(iIndex, binding)
        } else {
            if(binding.degree < degree) return // If the binding is already at a lower degree, do nothing
            if (issuerIndex == undefined || binding.authorIndexes.has(issuerIndex)) return
            binding.authorIndexes.add(issuerIndex)
            binding.votedCount++
            this.order(binding)
        }
        return binding
    }


    addBinding(binding: Binding) {
        this.set(binding.pIndex, binding)
        this.order(binding)
    }

    order(binding: Binding) {
        if (binding.votedCount > this.highest) {
            this.top = binding
            this.highest = binding.votedCount
        }
    }
}

export class BindingSignerMap extends Map<number, Binding> implements IBindingMap {

    
    addBinding(binding: Binding) {
        this.set(binding.iIndex, binding)
    }

}



