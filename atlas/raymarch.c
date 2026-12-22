// Planar depth of a heightfield seen from a pinhole camera, for Atlas depth-guided generation.
//
//   raymarch <heightmap.f32> <nx> <nz> <x0> <z0> <cell> <params.txt> <out.f32>
//
// The heightmap is nx*nz little-endian float32 heights in metres, row-major with z rows; cell (i, j) covers
// x0 + i*cell .. +cell and z0 + j*cell .. +cell. Y is up (Atlas "rub" world, same as three.js).
// params.txt: px py pz  rx ry rz  ux uy uz  fx fy fz  focal_x focal_y cx cy  width height
//   (camera position; right, up and forward unit vectors; intrinsics in pixels). Output: width*height float32 planar
//   depth along the forward axis, 0 where the ray hits nothing (sky).
// Build: gcc -O3 -march=native -ffast-math -o raymarch raymarch.c -lm
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static float *H; static int NX, NZ; static float X0, Z0, CELL;

static float height(float x, float z) {
  int i = (int)floorf((x - X0) / CELL), j = (int)floorf((z - Z0) / CELL);
  if (i < 0 || j < 0 || i >= NX || j >= NZ) return -1e9f;  // outside: no ground
  return H[(size_t)j * NX + i];
}

int main(int argc, char **argv) {
  if (argc != 9) { fprintf(stderr, "usage: raymarch hm.f32 nx nz x0 z0 cell params.txt out.f32\n"); return 1; }
  NX = atoi(argv[2]); NZ = atoi(argv[3]); X0 = atof(argv[4]); Z0 = atof(argv[5]); CELL = atof(argv[6]);
  H = malloc(sizeof(float) * (size_t)NX * NZ);
  FILE *f = fopen(argv[1], "rb");
  if (!f || fread(H, sizeof(float), (size_t)NX * NZ, f) != (size_t)NX * NZ) { fprintf(stderr, "bad heightmap\n"); return 1; }
  fclose(f);
  float p[3], r[3], u[3], fw[3], fx, fy, cx, cy; int W, Ht;
  f = fopen(argv[7], "r");
  if (!f || fscanf(f, "%f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %f %d %d", &p[0], &p[1], &p[2], &r[0], &r[1], &r[2],
                   &u[0], &u[1], &u[2], &fw[0], &fw[1], &fw[2], &fx, &fy, &cx, &cy, &W, &Ht) != 18) {
    fprintf(stderr, "bad params\n"); return 1;
  }
  fclose(f);
  float hmax = -1e9f;
  for (size_t k = 0; k < (size_t)NX * NZ; k++) if (H[k] > hmax) hmax = H[k];
  float *out = calloc((size_t)W * Ht, sizeof(float));
  const float step = CELL * 0.75f, tmax = 40000.f;
  #pragma omp parallel for schedule(dynamic, 8)
  for (int v = 0; v < Ht; v++) {
    for (int x = 0; x < W; x++) {
      // ray through the pixel centre: camera looks along +forward, +x right, +y down in the image
      float a = (x + 0.5f - cx) / fx, b = -(v + 0.5f - cy) / fy;
      float d[3] = {fw[0] + a * r[0] + b * u[0], fw[1] + a * r[1] + b * u[1], fw[2] + a * r[2] + b * u[2]};
      float n = sqrtf(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
      d[0] /= n; d[1] /= n; d[2] /= n;
      // start where the ray comes down to the tallest roof
      float t = 0.f;
      if (p[1] > hmax) { if (d[1] >= 0.f) continue; t = (p[1] - hmax) / -d[1]; }
      // and stop where it leaves the map's rectangle
      float tend = tmax, X1 = X0 + NX * CELL, Z1 = Z0 + NZ * CELL;
      if (d[0] > 1e-6f) tend = fminf(tend, (X1 - p[0]) / d[0]); else if (d[0] < -1e-6f) tend = fminf(tend, (X0 - p[0]) / d[0]);
      if (d[2] > 1e-6f) tend = fminf(tend, (Z1 - p[2]) / d[2]); else if (d[2] < -1e-6f) tend = fminf(tend, (Z0 - p[2]) / d[2]);
      float prev = t, hit = -1.f;
      for (; t < tend; t += step) {
        float y = p[1] + t * d[1];
        if (y < -50.f && d[1] < 0.f) break;
        if (y <= height(p[0] + t * d[0], p[2] + t * d[2])) { hit = t; break; }
        prev = t;
      }
      if (hit < 0.f) continue;
      float lo = prev, hi = hit;  // refine the crossing
      for (int k = 0; k < 12; k++) {
        float m = 0.5f * (lo + hi);
        if (p[1] + m * d[1] <= height(p[0] + m * d[0], p[2] + m * d[2])) hi = m; else lo = m;
      }
      out[(size_t)v * W + x] = hi * (d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]);  // planar depth
    }
  }
  f = fopen(argv[8], "wb");
  fwrite(out, sizeof(float), (size_t)W * Ht, f);
  fclose(f);
  return 0;
}
