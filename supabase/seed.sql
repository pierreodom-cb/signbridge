-- Seed: sign languages + a starter vocabulary of concepts.
-- No sign videos are seeded on purpose: signs come from (ideally Deaf) contributors,
-- with provenance and community verification. That is the point of the project.

insert into public.sign_languages (code, abbr, name, native_name, region, flag, spoken_lang) values
  ('ase', 'ASL',    'American Sign Language',          null,                                'United States, English-speaking Canada', '🇺🇸', 'en'),
  ('fcs', 'LSQ',    'Quebec Sign Language',            'Langue des signes québécoise',      'Québec, Canada',                          '🇨🇦', 'fr'),
  ('mfs', 'LSM',    'Mexican Sign Language (MSL)',     'Lengua de Señas Mexicana',          'Mexico',                                  '🇲🇽', 'es'),
  ('bfi', 'BSL',    'British Sign Language',           null,                                'United Kingdom',                          '🇬🇧', 'en'),
  ('fsl', 'LSF',    'French Sign Language',            'Langue des signes française',       'France',                                  '🇫🇷', 'fr'),
  ('asf', 'Auslan', 'Australian Sign Language',        null,                                'Australia',                               '🇦🇺', 'en'),
  ('ssp', 'LSE',    'Spanish Sign Language',           'Lengua de signos española',         'Spain',                                   '🇪🇸', 'es'),
  ('bzs', 'Libras', 'Brazilian Sign Language',         'Língua Brasileira de Sinais',       'Brazil',                                  '🇧🇷', 'pt'),
  ('gsg', 'DGS',    'German Sign Language',            'Deutsche Gebärdensprache',          'Germany',                                 '🇩🇪', 'de'),
  ('jsl', 'JSL',    'Japanese Sign Language',          '日本手話',                            'Japan',                                   '🇯🇵', 'ja'),
  ('ins', 'ISL',    'Indian Sign Language',            null,                                'India',                                   '🇮🇳', 'hi'),
  ('xml', 'BIM',    'Malaysian Sign Language (MSL)',   'Bahasa Isyarat Malaysia',           'Malaysia',                                '🇲🇾', 'ms')
on conflict (code) do nothing;

insert into public.concepts (slug, english, category, aliases) values
  -- greetings & courtesy
  ('hello',       'hello',       'greetings', '{hi,bonjour,salut,hola,olá,hallo}'),
  ('goodbye',     'goodbye',     'greetings', '{bye,"au revoir",adiós,adios,tchau,tschüss}'),
  ('thank-you',   'thank you',   'greetings', '{thanks,merci,gracias,obrigado,obrigada,danke}'),
  ('please',      'please',      'greetings', '{"s''il vous plaît","por favor",bitte}'),
  ('sorry',       'sorry',       'greetings', '{désolé,desole,perdón,perdon,"lo siento",desculpa}'),
  ('nice-to-meet-you', 'nice to meet you', 'greetings', '{enchanté,enchante,"mucho gusto",encantado}'),
  ('welcome',     'welcome',     'greetings', '{bienvenue,bienvenido,bienvenida,bem-vindo}'),
  -- basics
  ('yes',         'yes',         'basics',    '{oui,sí,si,sim,ja}'),
  ('no',          'no',          'basics',    '{non,não,nao,nein}'),
  ('name',        'name',        'basics',    '{nom,nombre,nome}'),
  ('my',          'my',          'basics',    '{mine,mon,ma,mes,mi,mis}'),
  ('you',         'you',         'basics',    '{tu,toi,vous,usted}'),
  ('me',          'me',          'basics',    '{i,moi,je,yo}'),
  ('more',        'more',        'basics',    '{plus,más,mas,mais}'),
  ('finish',      'finish',      'basics',    '{done,finished,fini,terminé,terminado,listo}'),
  ('again',       'again',       'basics',    '{repeat,encore,"otra vez","de nuevo"}'),
  ('slow',        'slow',        'basics',    '{slowly,lent,lentement,despacio,lento}'),
  ('wait',        'wait',        'basics',    '{attendre,attends,espera,esperar}'),
  ('stop',        'stop',        'basics',    '{arrête,arrete,alto}'),
  ('good',        'good',        'basics',    '{bon,bien,bueno,bom}'),
  ('bad',         'bad',         'basics',    '{mauvais,malo,mal,ruim}'),
  -- questions
  ('what',        'what',        'questions', '{quoi,que,qué}'),
  ('where',       'where',       'questions', '{où,ou,dónde,donde,onde}'),
  ('who',         'who',         'questions', '{qui,quién,quien,quem}'),
  ('when',        'when',        'questions', '{quand,cuándo,cuando,quando}'),
  ('why',         'why',         'questions', '{pourquoi,"por qué",porque}'),
  ('how',         'how',         'questions', '{comment,cómo,como}'),
  -- feelings & verbs
  ('love',        'love',        'feelings',  '{amour,aimer,amor,amar,"te amo","je t''aime"}'),
  ('happy',       'happy',       'feelings',  '{heureux,heureuse,feliz,contento}'),
  ('sad',         'sad',         'feelings',  '{triste}'),
  ('want',        'want',        'verbs',     '{vouloir,veux,querer,quiero}'),
  ('need',        'need',        'verbs',     '{besoin,necesitar,necesito,preciso}'),
  ('understand',  'understand',  'verbs',     '{comprendre,comprends,entender,entiendo,comprender}'),
  ('learn',       'learn',       'verbs',     '{apprendre,aprender}'),
  ('eat',         'eat',         'verbs',     '{manger,comer}'),
  ('drink',       'drink',       'verbs',     '{boire,beber,tomar}'),
  ('sign',        'sign',        'verbs',     '{signer,señar,senar,sinalizar}'),
  ('help',        'help',        'verbs',     '{aide,aider,ayuda,ayudar,ajuda}'),
  -- people & identity
  ('deaf',        'deaf',        'people',    '{sourd,sourde,sordo,sorda,surdo}'),
  ('hearing',     'hearing',     'people',    '{entendant,oyente,ouvinte}'),
  ('interpreter', 'interpreter', 'people',    '{interprète,interprete,intérprete}'),
  ('friend',      'friend',      'people',    '{ami,amie,amigo,amiga}'),
  ('family',      'family',      'people',    '{famille,familia,família}'),
  ('mother',      'mother',      'people',    '{mom,mère,mere,maman,madre,mamá,mãe}'),
  ('father',      'father',      'people',    '{dad,père,pere,papa,padre,papá,pai}'),
  -- places & things
  ('home',        'home',        'places',    '{house,maison,casa}'),
  ('school',      'school',      'places',    '{école,ecole,escuela,escola}'),
  ('work',        'work',        'places',    '{job,travail,trabajo,trabalho}'),
  ('bathroom',    'bathroom',    'places',    '{toilet,restroom,toilettes,baño,bano,banheiro}'),
  ('water',       'water',       'things',    '{eau,agua,água}'),
  ('food',        'food',        'things',    '{nourriture,comida}'),
  -- time
  ('today',       'today',       'time',      '{aujourd''hui,hoy,hoje}'),
  ('tomorrow',    'tomorrow',    'time',      '{demain,mañana,manana,amanhã}'),
  ('yesterday',   'yesterday',   'time',      '{hier,ayer,ontem}'),
  ('now',         'now',         'time',      '{maintenant,ahora,agora}'),
  -- emergency (the "why this matters" category)
  ('emergency',   'emergency',   'emergency', '{urgence,emergencia,emergência}'),
  ('doctor',      'doctor',      'emergency', '{médecin,medecin,docteur,médico,medico}'),
  ('hospital',    'hospital',    'emergency', '{hôpital,hopital}'),
  ('pain',        'pain',        'emergency', '{hurt,douleur,dolor,dor}'),
  ('police',      'police',      'emergency', '{policía,policia}'),
  ('fire',        'fire',        'emergency', '{feu,incendie,fuego,incendio,fogo}'),
  ('allergy',     'allergy',     'emergency', '{allergie,alergia}'),
  ('medicine',    'medicine',    'emergency', '{médicament,medicament,medicina,remédio}')
on conflict (slug) do nothing;
