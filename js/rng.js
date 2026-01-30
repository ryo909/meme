// xorshift32: deterministic seeded RNG
export class RNG {
    constructor(seed = 12345) {
        this.state = (seed >>> 0) || 12345;
    }
    nextU32() {
        let x = this.state;
        x ^= x << 13; x >>>= 0;
        x ^= x >>> 17; x >>>= 0;
        x ^= x << 5; x >>>= 0;
        this.state = x >>> 0;
        return this.state;
    }
    next() {
        return this.nextU32() / 0xFFFFFFFF;
    }
    roll(p) {
        return this.next() < p;
    }
}
