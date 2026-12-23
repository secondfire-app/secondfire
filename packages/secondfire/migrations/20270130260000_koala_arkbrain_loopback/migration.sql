ALTER TABLE koala_organization_memory_connections
  DROP CONSTRAINT koala_organization_memory_connections_base_url_check,
  ADD CONSTRAINT koala_organization_memory_connections_base_url_check CHECK (
    base_url LIKE 'https://%' OR
    base_url ~ '^http://(127(\.[0-9]{1,3}){3}|\[::(1|ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4})\])(:[0-9]+)?$' OR
    base_url LIKE 'http+unix://%'
  );
