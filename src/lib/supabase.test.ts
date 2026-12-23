import { expect, test } from 'vitest'
import { errMsg } from './supabase'

test('quota de mails du projet : ne pas accuser la personne', () => {
  expect(errMsg({ message: 'email rate limit exceeded' })).toMatch(/Continuer avec Google/)
})

test('vraies tentatives répétées : message inchangé', () => {
  expect(errMsg({ message: 'Request rate limit reached' })).toMatch(/Trop de tentatives/)
  expect(errMsg({ message: 'For security purposes, you can only request this after 20 seconds.' })).toMatch(/Trop de tentatives/)
})
