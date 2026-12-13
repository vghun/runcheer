-- FR-064 / FR-066: a message may be a voice recording (WAV recorded in the browser, kept in the private Storage
-- bucket "voices"). The file is deleted by the API with the race, the run or the account.
alter table messages add column audio_key text;
alter table messages add column audio_ms integer;
