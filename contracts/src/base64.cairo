// Pure Cairo RFC-4648 Base64 encoder and decimal/hex formatters for onchain metadata.
// Streams 31-byte ByteArray words directly via Serde serialization (zero `ByteArray::at` and
// zero `ByteArray::append_word` calls in the 3-word fast path).

use core::traits::DivRem;

const B64_EQ: felt252 = 61; // '='

fn b64_table() -> Span<felt252> {
    array![
        65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, // A..P
        81, 82, 83, 84, 85, 86, 87, 88, 89, 90, // Q..Z
        97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, // a..p
        113, 114, 115, 116, 117, 118, 119, 120, 121, 122, // q..z
        48, 49, 50, 51, 52, 53, 54, 55, 56, 57, // 0..9
        43, 47, // '+', '/'
    ]
        .span()
}

/// Packs 186 bits (hi96: 96 bits, lo90: 90 bits) into a single 31-byte Base64 word.
fn encode_31_chars(
    hi96: u128, lo90: u128, d24: NonZero<u128>, d64: NonZero<u32>, table: Span<felt252>,
) -> felt252 {
    let (q, c3_u128) = DivRem::div_rem(hi96, d24);
    let (q, c2_u128) = DivRem::div_rem(q, d24);
    let (c0_u128, c1_u128) = DivRem::div_rem(q, d24);

    let (q, f3_u128) = DivRem::div_rem(lo90, d24);
    let (q, f2_u128) = DivRem::div_rem(q, d24);
    let (f0_u128, f1_u128) = DivRem::div_rem(q, d24);

    // c0..c3, f1..f3 are < 2^24; f0 is < 2^18 (all fit safely in u32)
    let (r, i3) = DivRem::div_rem(c0_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    let mut w = (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i3) = DivRem::div_rem(c1_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i3) = DivRem::div_rem(c2_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i3) = DivRem::div_rem(c3_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i2) = DivRem::div_rem(f0_u128.try_into().unwrap(), d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x1000000 + ((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2));

    let (r, i3) = DivRem::div_rem(f1_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i3) = DivRem::div_rem(f2_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w = w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3));

    let (r, i3) = DivRem::div_rem(f3_u128.try_into().unwrap(), d64);
    let (r, i2) = DivRem::div_rem(r, d64);
    let (i0, i1) = DivRem::div_rem(r, d64);
    w * 0x100000000
        + (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + *table.at(i3))
}

fn push_u128_bytes_msb(ref dst: Array<u8>, mut val: u128, count: usize) {
    if count == 0 {
        return;
    }
    let d256: NonZero<u128> = 256_u128.try_into().unwrap();
    let mut rev: Array<u8> = array![];
    let mut i: usize = 0;
    while i < count {
        let (q, b) = DivRem::div_rem(val, d256);
        rev.append(b.try_into().unwrap());
        val = q;
        i += 1;
    }
    let mut j = count;
    while j > 0 {
        j -= 1;
        dst.append(*rev.at(j));
    }
}

fn push_word_bytes_msb(ref dst: Array<u8>, word: felt252, byte_len: usize) {
    if byte_len == 0 {
        return;
    }
    let u: u256 = word.into();
    if byte_len <= 16 {
        push_u128_bytes_msb(ref dst, u.low, byte_len);
    } else {
        push_u128_bytes_msb(ref dst, u.high, byte_len - 16);
        push_u128_bytes_msb(ref dst, u.low, 16);
    }
}

pub fn encode_base64(input: @ByteArray) -> ByteArray {
    let input_len = input.len();
    if input_len == 0 {
        return "";
    }

    let mut ser: Array<felt252> = array![];
    input.serialize(ref ser);
    let n_words: usize = (*ser.at(0)).try_into().unwrap();
    let pending_word: felt252 = *ser.at(1 + n_words);
    let pending_len: usize = (*ser.at(2 + n_words)).try_into().unwrap();

    let table = b64_table();
    let d64: NonZero<u32> = 64_u32.try_into().unwrap();
    let d24: NonZero<u128> = 0x1000000_u128.try_into().unwrap();
    let d28: NonZero<u128> = 0x10000000_u128.try_into().unwrap();
    let d58: NonZero<u128> = 0x400000000000000_u128.try_into().unwrap();
    let d62: NonZero<u128> = 0x4000000000000000_u128.try_into().unwrap();
    let d86: NonZero<u128> = 0x4000000000000000000000_u128.try_into().unwrap();
    let d90: NonZero<u128> = 0x40000000000000000000000_u128.try_into().unwrap();
    let d124: NonZero<u128> = 0x10000000000000000000000000000000_u128.try_into().unwrap();

    let out_len = ((input_len + 2) / 3) * 4;
    let out_n_words = out_len / 31;
    let mut out_ser: Array<felt252> = array![out_n_words.into()];

    // Fast path: 3 x 31 input bytes (744 bits) -> 4 x 31 Base64 ASCII bytes (zero carry,
    // appended straight to the ByteArray Serde stream with zero split/shift overhead).
    let mut wi: usize = 0;
    while wi + 3 <= n_words {
        let u0: u256 = (*ser.at(1 + wi)).into();
        let u1: u256 = (*ser.at(2 + wi)).into();
        let u2: u256 = (*ser.at(3 + wi)).into();

        let (o0_hi, h0_rem) = DivRem::div_rem(u0.high, d24);
        let (l0_top, rem0) = DivRem::div_rem(u0.low, d62);
        let o0_lo = h0_rem * 0x40000000000000000_u128 + l0_top;

        let (h1_top, h1_rem) = DivRem::div_rem(u1.high, d86);
        let o1_hi = rem0 * 0x400000000_u128 + h1_top;
        let (l1_top, rem1) = DivRem::div_rem(u1.low, d124);
        let o1_lo = h1_rem * 16_u128 + l1_top;

        let (o2_hi, r1_rem) = DivRem::div_rem(rem1, d28);
        let (h2_top, h2_rem) = DivRem::div_rem(u2.high, d58);
        let o2_lo = r1_rem * 0x4000000000000000_u128 + h2_top;

        let (l2_top, o3_lo) = DivRem::div_rem(u2.low, d90);
        let o3_hi = h2_rem * 0x4000000000_u128 + l2_top;

        out_ser.append(encode_31_chars(o0_hi, o0_lo, d24, d64, table));
        out_ser.append(encode_31_chars(o1_hi, o1_lo, d24, d64, table));
        out_ser.append(encode_31_chars(o2_hi, o2_lo, d24, d64, table));
        out_ser.append(encode_31_chars(o3_hi, o3_lo, d24, d64, table));
        wi += 3;
    }

    // Tail: 0..=2 remaining full words + pending_word (<= 92 bytes total)
    let mut tail: Array<u8> = array![];
    while wi < n_words {
        push_word_bytes_msb(ref tail, *ser.at(1 + wi), 31);
        wi += 1;
    }
    push_word_bytes_msb(ref tail, pending_word, pending_len);

    let mut tail_ba: ByteArray = "";
    let tlen = tail.len();
    let mut ti: usize = 0;
    while ti + 3 <= tlen {
        let b0: u32 = (*tail.at(ti)).into();
        let b1: u32 = (*tail.at(ti + 1)).into();
        let b2: u32 = (*tail.at(ti + 2)).into();
        let triple = b0 * 65536 + b1 * 256 + b2;
        let (q, i3) = DivRem::div_rem(triple, d64);
        let (q, i2) = DivRem::div_rem(q, d64);
        let (i0, i1) = DivRem::div_rem(q, d64);
        tail_ba
            .append_word(
                (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256
                    + *table.at(i3)),
                4,
            );
        ti += 3;
    }

    let rem = tlen - ti;
    if rem == 1 {
        let b0: u32 = (*tail.at(ti)).into();
        let triple = b0 * 65536;
        let (q, _) = DivRem::div_rem(triple, d64);
        let (q, _) = DivRem::div_rem(q, d64);
        let (i0, i1) = DivRem::div_rem(q, d64);
        tail_ba
            .append_word(
                (((*table.at(i0) * 256 + *table.at(i1)) * 256 + B64_EQ) * 256 + B64_EQ), 4,
            );
    } else if rem == 2 {
        let b0: u32 = (*tail.at(ti)).into();
        let b1: u32 = (*tail.at(ti + 1)).into();
        let triple = b0 * 65536 + b1 * 256;
        let (q, _) = DivRem::div_rem(triple, d64);
        let (q, i2) = DivRem::div_rem(q, d64);
        let (i0, i1) = DivRem::div_rem(q, d64);
        tail_ba
            .append_word(
                (((*table.at(i0) * 256 + *table.at(i1)) * 256 + *table.at(i2)) * 256 + B64_EQ), 4,
            );
    }

    let mut tail_ser: Array<felt252> = array![];
    tail_ba.serialize(ref tail_ser);
    let tail_n_words: usize = (*tail_ser.at(0)).try_into().unwrap();
    let mut twi: usize = 0;
    while twi < tail_n_words {
        out_ser.append(*tail_ser.at(1 + twi));
        twi += 1;
    }
    out_ser.append(*tail_ser.at(1 + tail_n_words)); // pending_word
    out_ser.append(*tail_ser.at(2 + tail_n_words)); // pending_word_len

    let mut out_span = out_ser.span();
    Serde::<ByteArray>::deserialize(ref out_span).unwrap()
}

pub fn u64_to_decimal(mut value: u64) -> ByteArray {
    if value == 0 {
        return "0";
    }
    let mut digits: Array<u8> = array![];
    while value > 0 {
        let d: u8 = (value % 10).try_into().unwrap();
        digits.append(d + 48);
        value /= 10;
    }
    let mut out: ByteArray = "";
    let mut i = digits.len();
    while i > 0 {
        i -= 1;
        out.append_byte(*digits.at(i));
    }
    out
}

fn hex_nibble(n: u8) -> u8 {
    if n < 10 {
        n + 48
    } else {
        n - 10 + 97
    }
}

/// Formats a u256 as a compact lowercase hex string (`0x12ab..ef34` when long, full hex when short).
pub fn u256_to_short_hex(value: u256) -> ByteArray {
    let mut full: Array<u8> = array![];
    let mut v = value;
    if v == 0 {
        return "0x0";
    }
    while v > 0 {
        let nib: u8 = (v.low & 0xf).try_into().unwrap();
        full.append(hex_nibble(nib));
        v = u256 {
            low: (v.low / 16) + ((v.high & 0xf) * 0x10000000000000000000000000000000),
            high: v.high / 16,
        };
    }

    let len = full.len();
    let mut out: ByteArray = "0x";
    if len <= 12 {
        let mut i = len;
        while i > 0 {
            i -= 1;
            out.append_byte(*full.at(i));
        }
        return out;
    }

    // First 6 high nibbles + ".." + last 4 low nibbles
    let mut i: usize = 0;
    while i < 6 {
        out.append_byte(*full.at(len - 1 - i));
        i += 1;
    }
    out.append(@"..");
    let mut j: usize = 4;
    while j > 0 {
        j -= 1;
        out.append_byte(*full.at(j));
    }
    out
}
