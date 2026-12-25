# syntax=docker/dockerfile:1
# Next.js is built once on the CI runner; this image only packages that output. The final stage has no RUN,
# so build.yml assembles the amd64 and arm64 images on one runner without emulation. bcrypt needs no
# per-architecture install: its package ships prebuilt linux-x64 and linux-arm64 (musl) binaries.

# appuser/nodejs (1001), created on the build machine; /etc/passwd and /etc/group are the same on every architecture
FROM --platform=$BUILDPLATFORM node:22-alpine AS users
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 appuser

# Debian's PulseAudio with everything it and Spotify's player (downloaded when used, see src/lib/airplay/soloist.ts) load,
# for the image's architecture: only unpacked here, never run. All in one folder, with each package's licence
FROM --platform=$BUILDPLATFORM debian:trixie-slim AS sound
ARG TARGETARCH
WORKDIR /work
RUN dpkg --add-architecture $TARGETARCH && apt-get update -qq \
  && apt-get download $(for p in libasyncns0 libatomic1 libc6 libcap2 libdbus-1-3 libflac14 gcc-14-base libgcc-s1 libgomp1 libltdl7 libmp3lame0 libmpg123-0t64 \
    libogg0 libopus0 liborc-0.4-0t64 libpulse0 libsndfile1 libsoxr0 libspeexdsp1 libsystemd0 libtdb1 libvorbis0a libvorbisenc2 libwrap0 libx11-6 \
    libx11-xcb1 libxau6 libxcb1 libxdmcp6 pulseaudio; do echo $p:$TARGETARCH; done) \
  && for d in *.deb; do dpkg-deb -x $d root; done \
  && mkdir -p /opt/sound/lib /opt/sound/licences \
  && for f in ld-linux-*.so.* libFLAC.so.14 libX11-xcb.so.1 libX11.so.6 libXau.so.6 libXdmcp.so.6 libasyncns.so.0 libatomic.so.1 libc.so.6 libcap.so.2 \
    libdbus-1.so.3 libdl.so.2 libgcc_s.so.1 libgomp.so.1 libltdl.so.7 libm.so.6 libmp3lame.so.0 libmpg123.so.0 libogg.so.0 libopus.so.0 liborc-0.4.so.0 \
    libprotocol-native.so libpthread.so.0 libpulse.so.0 libpulsecommon-*.so libpulsecore-*.so libresolv.so.2 librt.so.1 libsndfile.so.1 libsoxr.so.0 \
    libspeexdsp.so.1 libsystemd.so.0 libtdb.so.1 libvorbis.so.0 libvorbisenc.so.2 libwrap.so.0 libxcb.so.1 \
    module-native-protocol-unix.so module-pipe-sink.so module-suspend-on-idle.so pulseaudio; do \
      s=$(find root/usr/lib root/usr/bin -name "$f" ! -type d | head -n 1); test -n "$s" || { echo "missing: $f"; exit 1; }; \
      cp -L "$s" /opt/sound/lib/; done \
  && for d in root/usr/share/doc/*/copyright; do p=${d%/copyright}; cp -L "$d" /opt/sound/licences/${p##*/}; done

# Alpine's script (util-linux), for the image's architecture: the terminal in which Claude Code gives its backup token
FROM --platform=$BUILDPLATFORM node:22-alpine AS terminal
ARG TARGETARCH
RUN arch=$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64) \
  && apk add -q --root /terminal --initdb --arch $arch --no-scripts --keys-dir /usr/share/apk/keys/$arch --repositories-file /etc/apk/repositories util-linux-misc

FROM node:22-alpine AS runner
WORKDIR /app

COPY --link --from=users /etc/passwd /etc/group /etc/shadow /etc/
COPY --link --from=users --chown=1001:1001 /home/appuser /home/appuser

# Pre-built output from the build step in build.yml
COPY --link --chown=1001:1001 public ./public
COPY --link --chown=1001:1001 .next/standalone ./
COPY --link --chown=1001:1001 .next/static ./.next/static

# Spotify on a HomePod: PulseAudio, and the libraries it and Spotify's own player need (soloist.ts)
COPY --link --from=sound /opt/sound /opt/sound

# Tuya cameras and cameras by address: ffmpeg (GPL, its own process) gives the live view and pictures
COPY --link --from=mwader/static-ffmpeg:9.1-1 /ffmpeg /usr/bin/

# Claude's backup token (claude-code.ts)
COPY --link --from=terminal /terminal/usr/bin/script /usr/bin/

USER appuser
EXPOSE 8028
# NEXT_MANUAL_SIG_HANDLE: Next.js leaves SIGTERM to instrumentation.ts, which tells open pages about the restart first
ENV PORT=8028 HOSTNAME=0.0.0.0 NEXT_MANUAL_SIG_HANDLE=true

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8028/api/health || exit 1

CMD ["node", "server.js"]
