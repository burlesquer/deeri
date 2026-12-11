# Deeri 서버 이미지. 저장소 루트에서 빌드한다:
#   docker build -f apps/server/Dockerfile -t deeri-server .
# 서버는 TypeScript를 tsx로 바로 실행하므로 따로 컴파일하는 단계가 없다.
FROM node:24-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# 의존성만 먼저 설치해 소스가 바뀌어도 이 층을 다시 쓰게 한다.
# 잠금 파일이 워크스페이스 전체를 가리키므로 package.json은 모두 복사하고, 설치는 서버에 필요한 것만 한다.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/welfare-collector/package.json packages/welfare-collector/
COPY apps/desktop/package.json apps/desktop/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev --workspace @deeri/server --workspace @deeri/shared \
  && npm cache clean --force

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server/src apps/server/src
COPY apps/server/tsconfig.json apps/server/

# DB와 캡처는 컨테이너 밖 볼륨(/data)에 둔다. 컨테이너를 새로 띄워도 남아야 한다.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
ENV HOST=0.0.0.0 PORT=8787 DATABASE_PATH=/data/deeri.sqlite

USER node
WORKDIR /app/apps/server
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

# npm을 거치지 않고 node로 바로 띄워야 종료 신호(SIGTERM)가 서버에 닿아 DB를 닫고 끝난다.
CMD ["node", "--import", "tsx", "src/main.ts"]
