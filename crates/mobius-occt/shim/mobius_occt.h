/*
 * Mobius's CAD kernel shim: a few plain C calls over Open CASCADE (OCCT), built into its own library
 * (mobius_occt.dll, libmobius_occt.so) that Mobius opens when CAD first needs it. OCCT is LGPL-2.1 with the Open
 * CASCADE exception: it stays in its own libraries, linked dynamically, so Mobius itself stays MIT.
 *
 * Keep this list short: every call here is one a kernel of Mobius's own must answer to replace it.
 * Lengths are millimetres, angles degrees. A shape is an opaque handle; free each one made with occt_free.
 * Calls that fail return NULL or a negative number, and occt_error() says why (per thread).
 */
#ifndef MOBIUS_OCCT_H
#define MOBIUS_OCCT_H
#ifdef _WIN32
#define MOBIUS_OCCT_API __declspec(dllexport)
#else
#define MOBIUS_OCCT_API __attribute__((visibility("default")))
#endif
#ifdef __cplusplus
extern "C" {
#endif

/* Bumped when a call changes; Mobius checks it before using any other. */
#define MOBIUS_OCCT_ABI 2

typedef struct occt_shape occt_shape;

typedef struct occt_mesh {
  float *positions;      /* x y z, three a corner */
  unsigned *indices;     /* three a triangle */
  unsigned *faces;       /* the B-rep face each triangle is part of, from 0 */
  unsigned corners, triangles;
} occt_mesh;

typedef struct occt_lines {
  double *xy;              /* x y, two a point, on the drawing (x right, y up) */
  unsigned *starts;        /* where each line's points start, counted in points; one more entry than lines */
  unsigned char *hidden;   /* 1 for a line behind the part (drawn dashed), 0 for one that is seen */
  unsigned lines, points;
} occt_lines;

MOBIUS_OCCT_API int occt_abi(void);
MOBIUS_OCCT_API const char *occt_error(void);

/* Solids, as CAD's shapes are: a box centred on x and y with its base at z 0; a cylinder (a cone when r2 differs)
   standing on z 0; a sphere and a torus about the origin. */
MOBIUS_OCCT_API occt_shape *occt_box(double w, double d, double h);
MOBIUS_OCCT_API occt_shape *occt_cylinder(double r, double r2, double h);
MOBIUS_OCCT_API occt_shape *occt_sphere(double r);
MOBIUS_OCCT_API occt_shape *occt_torus(double r, double tube);
/* An outline (x y pairs, n of them) drawn on z 0 and pulled up h. `bulges` (n of them, or null for all straight) makes
   edge i, from point i to the next, an arc: tan of a quarter of the angle it turns through, positive anticlockwise. */
MOBIUS_OCCT_API occt_shape *occt_prism(const double *xy, const double *bulges, int n, double h);
/* An outline (r z pairs, with bulges as occt_prism) turned a whole turn about the z axis. */
MOBIUS_OCCT_API occt_shape *occt_revolve(const double *rz, const double *bulges, int n);

/* A copy moved by a 3 × 4 matrix, row by row: turns, mirrors and moves (no stretching). */
MOBIUS_OCCT_API occt_shape *occt_transformed(const occt_shape *s, const double *m);
/* 0 joins, 1 cuts b from a, 2 keeps where both are. */
MOBIUS_OCCT_API occt_shape *occt_boolean(const occt_shape *a, const occt_shape *b, int op);
/* Edges rounded at radius r: the listed edges (numbered as occt_counts counts them), or every edge when n is 0. */
MOBIUS_OCCT_API occt_shape *occt_fillet(const occt_shape *s, double r, const int *edges, int n);
/* Hollowed to walls `thickness` thick (inside), left open at the listed faces. */
MOBIUS_OCCT_API occt_shape *occt_shell(const occt_shape *s, double thickness, const int *faces, int n);
/* Edges bevelled back `d` on both faces: the listed edges, or every edge when n is 0. */
MOBIUS_OCCT_API occt_shape *occt_chamfer(const occt_shape *s, double d, const int *edges, int n);
/* What each edge is, numbered as occt_counts counts them: 7 numbers an edge into `out` (room for `max` edges): its
   middle x y z, the way it runs there x y z, and its kind (0 a line, 1 a circle, 2 any other curve). Returns how many
   edges there are, or -1. */
MOBIUS_OCCT_API int occt_edges(const occt_shape *s, double *out, int max);
/* What each face is: its middle x y z, the way it faces out there x y z (0 0 0 when it is curved), and its kind
   (0 flat, 1 part of a cylinder, 2 any other surface). Returns how many faces there are, or -1. */
MOBIUS_OCCT_API int occt_faces(const occt_shape *s, double *out, int max);

MOBIUS_OCCT_API double occt_volume(const occt_shape *s);
MOBIUS_OCCT_API int occt_valid(const occt_shape *s);
MOBIUS_OCCT_API int occt_counts(const occt_shape *s, int *faces, int *edges);
/* Bounds: min x y z, then max x y z. */
MOBIUS_OCCT_API int occt_bounds(const occt_shape *s, double *out6);

/* A shape made of several solids, each kept as it is (not joined), with a name each (UTF-8; null or empty for none). */
MOBIUS_OCCT_API occt_shape *occt_together(const occt_shape *const *all, const char *const *names, int n);
/* The solids in a shape: how many, each one by its number from 0, and its name ("" when it has none; kept until the
   shape is freed). */
MOBIUS_OCCT_API int occt_solids(const occt_shape *s);
MOBIUS_OCCT_API occt_shape *occt_solid(const occt_shape *s, int i);
MOBIUS_OCCT_API const char *occt_solid_name(const occt_shape *s, int i);

/* STEP, in millimetres whatever unit the file is in. The solids keep their names both ways. */
MOBIUS_OCCT_API int occt_write_step(const occt_shape *s, const char *path);
MOBIUS_OCCT_API occt_shape *occt_read_step(const char *path);

/* Triangles for drawing, no further than `tolerance` from the true surface. */
MOBIUS_OCCT_API int occt_mesh_of(const occt_shape *s, double tolerance, occt_mesh *out);
MOBIUS_OCCT_API void occt_free_mesh(occt_mesh *m);
/* The part drawn as seen looking along `look` (x y z), `right` the drawing's x: its seen and hidden edges and the
   outlines of its curved faces, with no perspective, curves made of pieces within `tolerance` mm. */
MOBIUS_OCCT_API int occt_drawing(const occt_shape *s, const double *look, const double *right, double tolerance, occt_lines *out);
MOBIUS_OCCT_API void occt_free_lines(occt_lines *l);
MOBIUS_OCCT_API void occt_free(occt_shape *s);

#ifdef __cplusplus
}
#endif
#endif
