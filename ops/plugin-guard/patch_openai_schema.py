import glob

# Patch OpenAI plugin so arbitrary custom model names get a schema (fallback to a predefined model).
# Safe to run repeatedly; no-op when already patched.
pats = glob.glob('/app/storage/cwd/langgenius/openai-*/models/llm/llm.py')
old_schema = '''        schema = {item.model: item for item in self.predefined_models()}.get(
            _base_model(model)
        )
        if schema is None:
            raise ValueError(f"Base model {_base_model(model)} not found")'''
new_schema = '''        predefined = {item.model: item for item in self.predefined_models()}
        schema = predefined.get(_base_model(model))
        if schema is None:
            for _fb in ("gpt-4o-mini", "gpt-4.1-mini", "gpt-4o-2024-11-20"):
                if _fb in predefined:
                    schema = predefined[_fb]
                    break
            if schema is None and predefined:
                schema = next(iter(predefined.values()))
        if schema is None:
            raise ValueError(f"Base model {_base_model(model)} not found")'''
old_tok = '        return tokens.count_messages(_base_model(model), prompt_messages, tools)'
new_tok = '''        _m = _base_model(model)
        try:
            return tokens.count_messages(_m, prompt_messages, tools)
        except Exception:
            return tokens.count_messages("gpt-4o-mini", prompt_messages, tools)'''

for p in pats:
    s = open(p).read()
    changed = False
    if old_schema in s:
        s = s.replace(old_schema, new_schema)
        changed = True
    if old_tok in s:
        s = s.replace(old_tok, new_tok)
        changed = True
    if changed:
        open(p, 'w').write(s)
        print('PATCHED', p)
    else:
        print('NO-MATCH', p)
