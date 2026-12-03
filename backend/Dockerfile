FROM rust:1-slim AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main(){}" > src/main.rs && cargo build --release && rm -rf src
COPY src ./src
RUN touch src/main.rs && cargo build --release && mkdir /data

FROM gcr.io/distroless/cc-debian12
COPY --from=build /app/target/release/lc-wrapped-api /lc-wrapped-api
# Writable dir for the stats file (named volumes inherit this ownership)
COPY --from=build --chown=65532:65532 /data /data
ENV PORT=8080
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/lc-wrapped-api"]
