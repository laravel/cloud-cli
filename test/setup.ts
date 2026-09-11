// Keep tests independent of the developer's own Cloud credentials and API target.
process.env.LARAVEL_CLOUD_TOKEN = ''
delete process.env.CLOUD_BASE_URL
