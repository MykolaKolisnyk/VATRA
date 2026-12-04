# Draft: lazy story video conversion

Story editor accepts common video containers and converts locally to MP4 (H.264/AAC), with bounded input/output, 180s timeout and cancellation. No engine load on ordinary navigation; no media sent to the engine CDN. Existing private story storage and RLS remain unchanged.

Engine: @ffmpeg/core 0.12.10 single-threaded, pinned SHA-256 for ESM and WASM. Upstream: https://github.com/ffmpegwasm/ffmpeg.wasm and https://github.com/FFmpeg/FFmpeg. Before release verify package hashes against the published package, license/source obligations for the GPL-enabled build, CSP/worker compatibility, browser performance, actual conversions of MOV/AVI/MKV/WebM and HEVC where supported, and cancellation/failure paths. Not all codecs, corrupted/DRM files or mobile memory limits can be supported. Posts, clips and messages still require integration. Do not merge until verified.

## Shared integration

The shared post-media API accepts common video containers for feed/profile/community posts, post editing, stories, clips and post comments. All new videos use the same single-worker FIFO; already prepared File objects are recognized without repeat transcoding. Clip duration is verified on the converted MP4. Original limits and private Storage buckets remain unchanged. A preview of an unsupported source may be unavailable before conversion. Direct messages are not integrated. Synthetic MOV, AVI and MKV test conversions passed on Chromium in run 46130175400 before this integration. Re-run all checks; verify mobile memory and licensing obligations before release.

## Remux optimization and release constraints

The previous integrated draft passed all six GitHub checks in run 46131868824, including the real Chromium conversion. New conservative ffprobe-based remux path: only H.264 Baseline/Main/High 8-bit 4:2:0 square-pixel streams, <=1280 per dimension, <=60 fps, level <=4.1, <=4 Mbps, optional AAC-LC mono/stereo <=48 kHz, no rotation/display side data. All uncertain or incompatible files retain the full conversion path. Both paths strip container/stream metadata and chapters and use faststart. This avoids re-encoding, not the initial engine download. Re-run actual browser tests before merge.

The exact upstream release is https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15 (core package version 0.12.10; FFmpeg n5.1.4). Its core package declares GPL-2.0-or-later. The Dockerfile identifies dependencies but some branches are mutable, so exact corresponding source availability and notice obligations are not yet established. Do not mark this draft ready solely on passing CI. Also verify applicable codec patent terms before public release; no commercial service or license has been purchased.

The pinned ffprobe wrapper can return Module.ret (-1) even when the underlying C function returns normally. The probe therefore requires a parseable complete JSON result, no stderr error, and no explicit positive/nonzero exit code. The remux fixture checks encoded packet SHA-256 values before/after. Explanatory comments belong here rather than in shipped runtime JS, in accordance with VATRA's existing audit.

Engine JS and WASM now load concurrently, still independently hash-verified before execution. Concurrent calls for the same File object without independent abort signals share one pending conversion; references are removed on settlement. Cancelled queued requests reject immediately and never start a worker. Existing MP4 still requires a verified remux to avoid publishing original metadata; no bypass based on extension or MIME. No new dependency.

## Output memory guard

The worker now checks the final virtual file size before calling FS.readFile, rejecting empty, invalid or oversized files without allocating a JavaScript copy. It also checks the returned length against the reported size. This does not bound FFmpeg's internal encoding memory or make mobile memory limits disappear. The isolated regression checks that invalid sizes never call readFile; the real browser conversions remain required.

## Engine download guard

The pinned engine fetch denies redirects and enforces separate 2 MiB JavaScript and 40 MiB WASM response limits, checking both the advertised size and the actual streamed bytes before hashing or execution. The smoke test checks that the published npm package fits the same limits, rejects misleading lengths and oversized streams, and verifies integrity. This bounds downloaded bytes, not total WASM memory; chunk assembly still needs a contiguous copy. Mobile profiling and licensing remain release gates.

## Worker memory and failure recovery

Reuse a single engine response chunk without assembly. Release the virtual input file after encoding, before reading the output. Transfer a whole standalone output ArrayBuffer directly instead of allocating a second MP4 copy; partial views or shared buffers still receive an exact-length copy. The parent worker handler releases the worker and rejects immediately on message decoding or File allocation failure, so the FIFO can continue. Asset revision verification now includes the video worker. No claim of measured mobile memory savings or production readiness; actual device profiling and licensing remain mandatory.

### Queue resource release

Queued cancellation now removes the pending entry immediately and clears its File reference, rather than retaining it until preceding work completes. The active conversion remains independent; the FIFO still permits only one worker. Post, clip and story uploads validate VATRA ID before starting conversion. Synthetic tests cover cancelled batches and invalid owners; mobile measurements remain required.

### Probe metadata limit

Before reading ffprobe JSON into JavaScript, check that its virtual file size is an integer between 1 byte and 1 MiB. Reject mismatched length or malformed UTF-8 and fall back to transcoding instead of trusting an incomplete compatibility probe. Always release the probe file and reset the engine. The bound limits the JavaScript copy, not FFmpeg's own virtual filesystem allocation or decoder RAM. No change to licensing or real-device release gates.

### Transcoded output compatibility

Full transcoding now caps output frame rate at 30 fps without forcing lower-rate sources to 30, sets H.264 level 4.1, and produces stereo AAC at 48 kHz if audio is present. The input mapping selects real video rather than attached cover images. The conservative remux path still preserves eligible original encoded streams, including compatible mono audio and higher frame rates. Added a 90 fps / 5.1-channel synthetic fixture to the browser conversion suite. This is a compatibility policy, not a measured mobile performance result; no production release or codec license clearance is implied.


### Anamorphic input compatibility

The full transcode scales using input display aspect ratio rather than coded width/height alone. Output remains square-pixel, even-sized and bounded to 1280 per dimension; a non-square-pixel source is fitted within its original coded bounds rather than stretched. Ordinary square-pixel input retains its prior dimensions unless scaling is needed. Native FFmpeg filter checks cover landscape, portrait and 1920×1080 inputs with three sample aspect ratios; real Chromium/WASM cases now include anamorphic landscape and portrait. Device profiling and full CI remain required.


### Failed engine download cleanup

The two pinned engine downloads share one AbortController. A network or integrity error in either cancels its sibling and revokes any already-created engine Blob URL; both must complete verification before import. Successful conversions preserve the same two verified URLs and revoke them in the existing worker finally block. Synthetic tests cover both partial completion and an interrupted pending peer. The existing overall conversion deadline remains unchanged.

### Bounded waiting queue

The single-worker FIFO accepts at most 12 distinct waiting conversions in the current page. Each waiting entry has a 180-second deadline independent of the active worker's conversion deadline; timed-out or cancelled entries release their file references and timers immediately. Concurrent callers sharing the same File still share one queue entry. A rejected or expired entry can be retried after capacity is available. This is a queue-retention limit, not a measurement of FFmpeg memory or device performance.


### Variable frame rate remux guard

Remux requires both ffprobe average and nominal frame-rate fractions to be well-formed positive safe integers with a ratio at most 60. A low average alone is not enough: variable-frame-rate input can have higher-rate bursts. Uncertain rates fall back to the existing H.264 transcode. Nominal rate is a conservative metadata heuristic, not a guaranteed measured peak frame rate. Regression coverage includes malformed fractions and a real mixed-cadence synthetic H.264 fixture.


### Progressive compatibility, decoder throughput and preview cleanup

Remux now requires progressive field order; the full transcode normalizes marked interlaced frames before scaling. The exact previous interlace revision passed the isolated real browser conversion step. The probe follows the primary real-video mapping rather than considering attached art or timed thumbnails and conservatively rejects advertised macroblock throughput above the H.264 level 4.1 ceiling, even when both nominal and average frame rates are below 60. Native synthetic attached-cover and interlace fixtures verify stream selection and progressive output. These checks use declared metadata, not proof that every frame is valid. Gallery and single-media picker cleanup explicitly clears old media sources, pauses/releases video elements, and revokes preview URLs. Detached gallery tile actions remain ignored. Actual pinned browser runs and device memory/license gates remain required.


### Verified output receipt

Before returning a converted file, inspect bounded ffprobe metadata on the output, not just the encoder exit code and byte count. The result must be MP4 with one non-cover H.264 progressive 4:2:0 video stream, positive duration and frame count, square pixels, even bounded dimensions and at most one compatible AAC audio stream. Reject additional streams and zero-frame files. A remux failing this check falls back to transcode; an invalid final transcode is rejected. This does not decode all frames or prove that all source duration was preserved. The native tests inspect a real attached-cover input, a real zero-frame MP4, progressive conversion and H.264/AAC results. The engine download also checks its absolute deadline before dispatch, read, hash acceptance and Blob creation. Verify the actual pinned WASM browser suite and real device/license gates before release.

### Mapped stream duration receipts

Reuse the bounded input probe when validating both remux and transcode. When the primary input video or selected audio has a positive declared stream duration, require the corresponding output duration not to be substantially shorter (0.5 seconds, or two video frames up to two seconds). Require selected source audio to remain present. Compare individual streams, not total container duration, so long audio cannot conceal shortened video. Unknown source duration remains an explicit limitation; this does not decode every frame or prove timestamp continuity. Native fixtures include a genuinely truncated but playable MP4 and mock mismatched video/audio durations.

### Worker receipt and cancellation boundary

Only the approved remux/transcode success envelope may create a prepared file. The absolute conversion deadline starts before worker construction and is checked before dispatch, before file allocation and after allocation. Engine stream readers actively cancel a stalled read when their peer aborts, without waiting indefinitely for a cancellation acknowledgement. Synthetic worker and real native fixture checks keep the queue recoverable after an invalid or expired receipt.

### Shared media preview deadline

The optional WebP generation shares one absolute ten-second deadline across bitmap decoding, fallback image decoding and adaptive encoding. A late result is ignored even when browser timer callbacks are delayed; decoder, canvas and object URL resources are released. The confirmed original upload remains usable without its optional preview.

Output validation rejects residual display rotation and unexpected audio; native and isolated browser fixtures exercise a 90-degree smartphone-style display matrix and verify upright square-pixel frames.

The remux decision and final output receipt share the H.264 profile, level, dimensions, square-pixel, progressive, frame-rate and macroblock throughput envelope; malformed probe fields cannot bypass it after encoding.

Known input stream durations now bound both unexpected truncation and extension, with the existing timing tolerance; AAC channel counts must be exact integers. Native shortened/extended fixtures exercise the symmetric output guard.

A single successful recent conversion may be reused for the exact original File object for up to two minutes (at most one normalized output, already capped at 50 MiB). The weak key does not retain the source. New successful conversions replace it; expiry and pagehide clear it. No disk/cache-storage persistence or cross-file matching; failed/aborted conversions are not retained. This reduces duplicate encoding on immediate Storage retry and does not change upload authorization or limits.

Recent video caching occurs only after at least one consumer accepts a valid, non-cancelled result, not merely on worker completion. Synthetic Storage failure/retry and cancellation-at-receipt handoff fixtures verify this boundary.
