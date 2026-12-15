FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && find dist -name "*.map" -delete

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
# A template: the image's entrypoint renders it into conf.d at start. The
# filter keeps envsubst off nginx's own $variables, and the empty default
# keeps nginx starting when the secret isn't set (the Worker then sees
# every visitor as one IP). CLIENT_IP_HEADER names the request header that
# holds the visitor's IP: fly.toml sets the Fly one, Kamal the proxy one.
COPY nginx.conf /etc/nginx/templates/default.conf.template
# njs picks the Markdown copy of a page for `Accept: text/markdown`. The module
# is in the image but only loads from the main context of nginx.conf.
RUN sed -i '1i load_module modules/ngx_http_js_module.so;' /etc/nginx/nginx.conf
COPY nginx/negotiate.js /etc/nginx/njs/negotiate.js
ENV NGINX_ENVSUBST_FILTER="EDGE_SECRET|CLIENT_IP_HEADER" EDGE_SECRET="" CLIENT_IP_HEADER=x_forwarded_for
# Fail the build, not the deploy, if nginx can't serve with this config: render
# the template as the entrypoint will, test it, start it for two requests (a
# missing njs function only fails on the first request, not in `nginx -t`),
# then put the stock file back.
RUN cp /etc/nginx/conf.d/default.conf /tmp/default.conf.stock \
 && envsubst '${EDGE_SECRET} ${CLIENT_IP_HEADER}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf \
 && nginx -t \
 && nginx \
 && wget -qO- --header 'Accept: text/markdown' http://127.0.0.1:8080/ | grep -q '^title:' \
 && wget -qO- http://127.0.0.1:8080/ | grep -qi '<!doctype html' \
 && nginx -s quit \
 && mv /tmp/default.conf.stock /etc/nginx/conf.d/default.conf

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
