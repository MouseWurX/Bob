/* WickBook v1 reference product and decode, plain C99, no dependencies.
 * Spec: ../FORMAT.md and ../PORTING.md. Public domain / same licence as the repository.
 * One coded part = a linear weight with K inputs (K % 128 == 0) and N outputs, stored as:
 *   idx (uint8 bytes), book (int8), book_scale (float32 [n_books]), row_scale (float16 [N]), sign (int8 [K]),
 *   books (uint32, 3 per book: dim, bits, offset of the book's first int8 in `book`),
 *   desc  (uint32, 2 per 128-row tile: book number, byte offset of the tile's indices in `idx`). */
#include <math.h>
#include <stdint.h>
#include <string.h>

#define WB_TILE 128
#define WB_HB 128

/* index i of a little-endian bit stream of `bits`-bit values (bit 0 = lowest bit of byte 0) */
static uint32_t wb_index(const uint8_t *p, int64_t i, int bits) {
    int64_t bit = i * bits;
    uint32_t v = 0;
    for (int k = 0; k < bits; k++, bit++) v |= (uint32_t)((p[bit >> 3] >> (bit & 7)) & 1) << k;
    return v;
}

static float wb_half(uint16_t h) {  /* IEEE half -> float */
    uint32_t s = (uint32_t)(h >> 15) << 31, e = (h >> 10) & 31, m = h & 1023, f;
    if (e == 0) { if (!m) f = s; else { float r = ldexpf((float)m, -24); return s ? -r : r; } }
    else if (e == 31) f = s | 0x7f800000u | (m << 13);
    else f = s | ((e + 112) << 23) | (m << 13);
    float r; memcpy(&r, &f, 4); return r;
}

/* in place: each 128 block of x becomes H x, H[i][j] = (-1)^popcount(i&j) / sqrt(128) (fast Walsh-Hadamard) */
void wb_fwht(float *x, int64_t K) {
    for (int64_t b = 0; b < K; b += WB_HB) {
        float *v = x + b;
        for (int h = 1; h < WB_HB; h <<= 1)
            for (int i = 0; i < WB_HB; i += h << 1)
                for (int j = i; j < i + h; j++) { float a = v[j], c = v[j + h]; v[j] = a + c; v[j + h] = a - c; }
        for (int i = 0; i < WB_HB; i++) v[i] *= 0.08838834764831845f; /* 1/sqrt(128) */
    }
}

/* y[N] = W x[K]. tmp: K floats of scratch. */
void wb_matvec(int64_t N, int64_t K, const uint8_t *idx, const int8_t *book, const float *book_scale,
               const uint16_t *row_scale, const int8_t *sign, const uint32_t *books, const uint32_t *desc,
               const float *x, float *y, float *tmp) {
    for (int64_t k = 0; k < K; k++) tmp[k] = x[k] * (float)sign[k];
    wb_fwht(tmp, K);                                   /* x' = H (sign * x), once per input vector */
    for (int64_t t = 0; t * WB_TILE < N; t++) {
        uint32_t b = desc[2 * t], off = desc[2 * t + 1];
        int dim = (int)books[3 * b], bits = (int)books[3 * b + 1];
        const int8_t *E = book + books[3 * b + 2];
        int64_t r0 = t * WB_TILE, r1 = r0 + WB_TILE < N ? r0 + WB_TILE : N, per_row = K / dim;
        for (int64_t r = r0; r < r1; r++) {
            float acc = 0.f;
            for (int64_t j = 0; j < per_row; j++) {
                const int8_t *e = E + (int64_t)wb_index(idx + off, (r - r0) * per_row + j, bits) * dim;
                for (int d = 0; d < dim; d++) acc += (float)e[d] * tmp[j * dim + d];
            }
            y[r] = acc * book_scale[b] * wb_half(row_scale[r]);
        }
    }
}

/* W[N*K] row-major floats (for a load-time decode or a test twin) */
void wb_dequant(int64_t N, int64_t K, const uint8_t *idx, const int8_t *book, const float *book_scale,
                const uint16_t *row_scale, const int8_t *sign, const uint32_t *books, const uint32_t *desc, float *W) {
    for (int64_t t = 0; t * WB_TILE < N; t++) {
        uint32_t b = desc[2 * t], off = desc[2 * t + 1];
        int dim = (int)books[3 * b], bits = (int)books[3 * b + 1];
        const int8_t *E = book + books[3 * b + 2];
        int64_t r0 = t * WB_TILE, r1 = r0 + WB_TILE < N ? r0 + WB_TILE : N, per_row = K / dim;
        for (int64_t r = r0; r < r1; r++) {
            float s = book_scale[b] * wb_half(row_scale[r]), *w = W + r * K;
            for (int64_t j = 0; j < per_row; j++) {
                const int8_t *e = E + (int64_t)wb_index(idx + off, (r - r0) * per_row + j, bits) * dim;
                for (int d = 0; d < dim; d++) w[j * dim + d] = (float)e[d] * s;
            }
            wb_fwht(w, K);                              /* rotated row back: W = Wr H diag(sign) (H is symmetric) */
            for (int64_t k = 0; k < K; k++) w[k] *= (float)sign[k];
        }
    }
}
