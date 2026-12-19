FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY dist/ /srv/
USER 10001:10001
EXPOSE 8081
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
