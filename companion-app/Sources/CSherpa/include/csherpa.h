// The small recognizer for "stop", "wait" and the like on the Mac: k2-fsa's sherpa-onnx (Apache License 2.0), opened
// from the libraries beside the app (scripts/fetch-keywords.sh) with dlopen, and only what KeywordSpotter.swift needs.
#ifndef CSHERPA_H
#define CSHERPA_H
#include <stdint.h>

typedef struct cs_spotter cs_spotter;

/// Opens the libraries and the model. NULL when that fails; `error` (at least 256 bytes) then says why.
cs_spotter *cs_open(const char *runtime, const char *library, const char *encoder, const char *decoder, const char *joiner,
                    const char *tokens, const char *keywords, float score, float threshold, char *error);
void cs_close(cs_spotter *spotter);
/// One stretch of sound; free it with cs_stream_free.
const void *cs_stream(cs_spotter *spotter);
void cs_stream_free(cs_spotter *spotter, const void *stream);
/// 16 kHz samples, -1 to 1.
void cs_accept(cs_spotter *spotter, const void *stream, const float *samples, int32_t count);
/// Looks at what came until it finds a phrase (1: its name, and the seconds of its first and last piece) or has seen all (0).
int32_t cs_next(cs_spotter *spotter, const void *stream, char *phrase, int32_t size, float *first, float *last);
#endif
