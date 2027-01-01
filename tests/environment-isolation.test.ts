import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertEnvironmentIsolation,
  isPostgresBackendMode,
  resolveAppEnvironment,
  resolveAuthProvider,
  resolveBackendProvider,
  resolveStorageProvider,
} from '../src/lib/config/environment.ts';

test('resolveAppEnvironment maps aliases deterministically', () => {
  assert.equal(resolveAppEnvironment('production'), 'production');
  assert.equal(resolveAppEnvironment('prod'), 'production');
  assert.equal(resolveAppEnvironment('uat'), 'uat');
  assert.equal(resolveAppEnvironment('staging'), 'uat');
  assert.equal(resolveAppEnvironment('preview'), 'uat');
  assert.equal(resolveAppEnvironment('development'), 'development');
  assert.equal(resolveAppEnvironment(''), 'development');
});

test('Production strictly rejects Supabase credentials', () => {
  assert.throws(
    () =>
      assertEnvironmentIsolation({
        NODE_ENV: 'production',
        NEXT_PUBLIC_APP_ENV: 'production',
        NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      }),
    /forbidden Supabase variables/i
  );
});

test('Production allows clean AWS configuration', () => {
  const result = assertEnvironmentIsolation({
    NODE_ENV: 'production',
    NEXT_PUBLIC_APP_ENV: 'production',
    AWS_REGION: 'ap-south-1',
    NEXT_PUBLIC_AWS_APPSYNC_ENDPOINT: 'https://id.appsync-api.ap-south-1.amazonaws.com/graphql',
  });
  assert.equal(result.appEnv, 'production');
  assert.equal(result.backendProvider, 'aws');
  assert.equal(result.warnings.length, 0);
});

test('UAT strictly rejects AWS production credentials', () => {
  assert.throws(
    () =>
      assertEnvironmentIsolation({
        NODE_ENV: 'test',
        NEXT_PUBLIC_APP_ENV: 'uat',
        NEXT_PUBLIC_SUPABASE_URL: 'https://uat.supabase.co',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
        AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      }),
    /AWS production credentials/i
  );
});

test('UAT warns when Supabase credentials are missing', () => {
  const result = assertEnvironmentIsolation({
    NODE_ENV: 'test',
    NEXT_PUBLIC_APP_ENV: 'uat',
  });
  assert.equal(result.appEnv, 'uat');
  assert.equal(result.backendProvider, 'supabase');
  assert.equal(result.warnings.length, 1);
});

test('Provider resolution blocks cross-environment overrides', () => {
  const prev = process.env.NEXT_PUBLIC_BACKEND_PROVIDER;
  try {
    process.env.NEXT_PUBLIC_BACKEND_PROVIDER = 'supabase';
    assert.throws(() => resolveBackendProvider('production'), /cannot use backend provider "supabase"/i);

    process.env.NEXT_PUBLIC_BACKEND_PROVIDER = 'aws';
    assert.throws(() => resolveBackendProvider('uat'), /cannot use backend provider "aws"/i);

    process.env.NEXT_PUBLIC_BACKEND_PROVIDER = 'postgres';
    assert.equal(resolveBackendProvider('production'), 'aws');
    assert.equal(resolveBackendProvider('development'), 'aws');
    assert.equal(isPostgresBackendMode({ NEXT_PUBLIC_BACKEND_PROVIDER: 'postgres' }), true);
    assert.equal(isPostgresBackendMode({ NEXT_PUBLIC_BACKEND_PROVIDER: 'aws' }), false);
    assert.throws(() => resolveBackendProvider('uat'), /cannot use backend provider "postgres"/i);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_BACKEND_PROVIDER;
    else process.env.NEXT_PUBLIC_BACKEND_PROVIDER = prev;
  }
});

test('Storage resolution blocks supabase-storage in Production', () => {
  const prev = process.env.NEXT_PUBLIC_STORAGE_PROVIDER;
  try {
    process.env.NEXT_PUBLIC_STORAGE_PROVIDER = 'supabase-storage';
    assert.throws(() => resolveStorageProvider('production'), /cannot use "supabase-storage"/i);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_STORAGE_PROVIDER;
    else process.env.NEXT_PUBLIC_STORAGE_PROVIDER = prev;
  }
});

test('Auth resolution uses Firebase by default in UAT and Production while blocking cross-env providers', () => {
  const prev = process.env.NEXT_PUBLIC_AUTH_PROVIDER;
  try {
    delete process.env.NEXT_PUBLIC_AUTH_PROVIDER;
    assert.equal(resolveAuthProvider('uat', 'supabase'), 'firebase');
    assert.equal(resolveAuthProvider('production', 'aws'), 'firebase');

    process.env.NEXT_PUBLIC_AUTH_PROVIDER = 'firebase';
    assert.equal(resolveAuthProvider('uat', 'supabase'), 'firebase');
    assert.equal(resolveAuthProvider('production', 'aws'), 'firebase');

    process.env.NEXT_PUBLIC_AUTH_PROVIDER = 'cognito';
    assert.equal(resolveAuthProvider('production', 'aws'), 'cognito');
    assert.throws(() => resolveAuthProvider('uat', 'supabase'), /cannot use auth provider "cognito"/i);

    process.env.NEXT_PUBLIC_AUTH_PROVIDER = 'supabase';
    assert.equal(resolveAuthProvider('uat', 'supabase'), 'supabase');
    assert.throws(() => resolveAuthProvider('production', 'aws'), /cannot use auth provider "supabase"/i);
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_AUTH_PROVIDER;
    else process.env.NEXT_PUBLIC_AUTH_PROVIDER = prev;
  }
});
