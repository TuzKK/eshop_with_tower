import json
import re
from collections import Counter
import numpy as np
import torch


def slice_arrays(arrays, start=None, stop=None):
    if arrays is None:
        return [None]

    if isinstance(arrays, np.ndarray):
        arrays = [arrays]

    if isinstance(start, list) and stop is not None:
        raise ValueError('The stop argument has to be None if the value of start '
                         'is a list.')
    elif isinstance(arrays, list):
        if hasattr(start, '__len__'):
            # hdf5 datasets only support list objects as indices
            if hasattr(start, 'shape'):
                start = start.tolist()
            return [None if x is None else x[start] for x in arrays]
        else:
            if len(arrays) == 1:
                return arrays[0][start:stop]
            return [None if x is None else x[start:stop] for x in arrays]
    else:
        if hasattr(start, '__len__'):
            if hasattr(start, 'shape'):
                start = start.tolist()
            return arrays[start]
        elif hasattr(start, '__getitem__'):
            return arrays[start:stop]
        else:
            return [None]


def single_score(rep):
    score = torch.mean(rep, 1)
    return score


def Cosine_Similarity(query, candidate, gamma=1, dim=-1):
    query_norm = torch.norm(query, dim=dim)
    candidate_norm = torch.norm(candidate, dim=dim)
    cosine_score = torch.sum(torch.mul(query, candidate), dim=-1)
    cosine_score = torch.div(cosine_score, query_norm * candidate_norm + 1e-8)
    cosine_score = torch.clamp(cosine_score, -1, 1.0) * gamma
    return cosine_score


def dual_augmented_loss(y, user_embedding, item_embedding, user_augment_vector, item_augment_vector):
    user_augment_vector = torch.squeeze(user_augment_vector)
    item_augment_vector = torch.squeeze(item_augment_vector)
    loss_u = torch.mean(torch.pow(y * user_augment_vector + (1 - y) * item_embedding - item_embedding, 2))
    loss_v = torch.mean(torch.pow(y * item_augment_vector + (1 - y) * user_embedding - user_embedding, 2))

    return loss_u,loss_v

def contrast_loss(y, user_embedding, item_embedding):
    # Normalize the embeddings
    user_embedding = torch.nn.functional.normalize(user_embedding, dim=-1)
    item_embedding = torch.nn.functional.normalize(item_embedding, dim=-1)

    # Set temperature parameter
    tau = 0.07

    # Compute similarity scores
    scores = torch.matmul(user_embedding, item_embedding.t()) / tau

    # Subtract max for numerical stability
    scores -= scores.max()

    exp_scores = scores.exp()

    # Compute the loss
    loss = torch.log(exp_scores.sum(dim=1)) - scores[range(scores.shape[0]), y]
    loss = loss.mean()

    return loss

# def contrast_loss(y, user_embedding, item_embedding):
#     # print(user_embedding.shape)
#     user_embedding = torch.nn.functional.normalize(user_embedding, dim=-1)
#     item_embedding = torch.nn.functional.normalize(item_embedding, dim=-1)
#     #
#     pos = 0
#     all = 0
#     tau = 0.001
#     pos_index = y.expand(y.shape[0], item_embedding.shape[1])

#     m = torch.nn.ZeroPad2d((0, item_embedding.shape[1] - user_embedding.shape[1], 0, 0))

#     user_embedding = m(user_embedding)

#     # print(user_embedding.shape,item_embedding.shape,pos_index.shape)

#     pos += torch.mean(user_embedding * item_embedding * pos_index) / tau

#     all += torch.mean(user_embedding * item_embedding) / tau



#     contras = -torch.log(torch.exp(pos) / torch.exp(all))
#     # print(contras)
#     return contras


def col_score(user_rep, item_rep, user_fea_col):
    # print(user_rep.shape)
    # print(item_rep.shape)
    query_norm = torch.norm(user_rep, dim=-1)
    temp = torch.zeros(size=item_rep.shape).cuda()

    candidate_norm = torch.norm(user_rep, dim=-1)

    split_user_rep = torch.split(user_rep, 128, 1)
    for i in range(user_fea_col):
        temp += split_user_rep[i] * item_rep
    score = torch.sum(temp, 1)
    score = torch.div(score, query_norm * candidate_norm + 1e-8)
    score = torch.clamp(score, -1, 1.0)
    return score


def col_score_2(user_rep, item_rep, user_fea_col, item_fea_col, embedding_dim):
    # print(user_rep.shape)
    # print(item_rep.shape)
    # print("col_score")
    user_rep = torch.reshape(user_rep, (-1, user_fea_col, embedding_dim))
    item_rep = torch.reshape(item_rep, (-1, item_fea_col, embedding_dim))

    return (user_rep @ item_rep.permute(0, 2, 1)).max(2).values.sum(1)


def fe_score(user_rep, item_rep, user_fea_col, item_fea_col, user_embedding_dim, item_embedding_dim):
    # print(user_rep.shape)
    # print(item_rep.shape)
    # print("col_score")
    score = []
    # user_embedding, item_embedding  = user_rep[0],item_rep[0]
    # user_rep = torch.reshape(user_embedding, (-1, user_fea_col, user_embedding_dim[0]))
    # item_rep = torch.reshape(item_embedding, (-1, item_fea_col, item_embedding_dim[0]))
    #
    # return (user_rep @ item_rep.permute(0, 2, 1)).max(2).values.sum(1)


    for i in range(len(user_embedding_dim)):
        # print(user_rep[i].shape)
        # print(item_rep[i].shape)
        user_temp = torch.reshape(user_rep[i], (-1, user_fea_col, user_embedding_dim[i]))
        item_temp = torch.reshape(item_rep[i], (-1, item_fea_col, item_embedding_dim[i]))
        
        # Calculate Dot Product
        dot_score = (user_temp @ item_temp.permute(0, 2, 1))
        
        # Scale by sqrt of embedding dimension to stabilize gradients and values
        scaling_factor = torch.sqrt(torch.tensor(user_embedding_dim[i], dtype=torch.float32, device=user_temp.device))
        dot_score = dot_score / scaling_factor
        
        score.append(dot_score.max(2).values.sum(1))
    
    score = torch.stack(score).transpose(1, 0)
    
    # Average over fields instead of Sum to prevent score explosion with more fields
    # or just Sum if we scaled enough. Let's try Mean to be safe for [0,1] target.
    # But IntTower usually sums. With scaling, sum should be manageable.
    # Let's use Sum but we already scaled by sqrt(dim).
    
    return torch.sum(score, 1)

def tokenize_text(text):
    if text is None:
        return []
    text = str(text).lower()
    text = re.sub(r"[^\w\s]", " ", text)
    parts = text.split()
    return [p for p in parts if p]

def bucketize_price(price, buckets):
    if price is None:
        return 0
    found = re.findall(r"[-+]?\d*\.\d+|\d+", str(price))
    if not found:
        return 0
    val = float(found[0])
    for i, border in enumerate(buckets):
        if val <= border:
            return i + 1
    return len(buckets) + 1

def build_item_feature_tables(meta_path, item2id, max_title_len=20, max_cat_len=5, max_vocab=10000,
                              max_brand=2000, max_cat_vocab=500, max_main_cat=200, price_buckets=None,
                              meta_info=None):
    if price_buckets is None:
        price_buckets = [0, 5, 10, 20, 50, 100, 200]
    if meta_info is None:
        brand_counter = Counter()
        word_counter = Counter()
        cat_counter = Counter()
        main_cat_counter = Counter()

        with open(meta_path, 'r', encoding='utf-8') as f:
            for line in f:
                try:
                    js = json.loads(line)
                except json.JSONDecodeError:
                    continue
                asin = js.get('asin')
                if asin not in item2id:
                    continue
                brand = str(js.get('brand', '')).strip()
                if brand:
                    brand_counter[brand] += 1
                title = js.get('title', '')
                word_counter.update(tokenize_text(title))
                cats = js.get('category', [])
                if isinstance(cats, list):
                    for c in cats:
                        if c:
                            cat_counter[c] += 1
                main_cat = str(js.get('main_cat', '')).strip()
                if main_cat:
                    main_cat_counter[main_cat] += 1

        brand2id = {b: i + 1 for i, (b, _) in enumerate(brand_counter.most_common(max_brand))}
        word2id = {w: i + 1 for i, (w, _) in enumerate(word_counter.most_common(max_vocab))}
        cat2id = {c: i + 1 for i, (c, _) in enumerate(cat_counter.most_common(max_cat_vocab))}
        main_cat2id = {c: i + 1 for i, (c, _) in enumerate(main_cat_counter.most_common(max_main_cat))}
    else:
        brand2id = meta_info.get('brand2id', {})
        word2id = meta_info.get('word2id', {})
        cat2id = meta_info.get('cat2id', {})
        main_cat2id = meta_info.get('main_cat2id', {})
        price_buckets = meta_info.get('price_buckets', price_buckets)
        max_title_len = meta_info.get('max_title_len', max_title_len)
        max_cat_len = meta_info.get('max_cat_len', max_cat_len)

    num_items = len(item2id) + 1
    item_brand = np.zeros((num_items,), dtype=np.int32)
    item_price = np.zeros((num_items,), dtype=np.int32)
    item_title = np.zeros((num_items, max_title_len), dtype=np.int32)
    item_cat = np.zeros((num_items, max_cat_len), dtype=np.int32)
    item_main_cat = np.zeros((num_items,), dtype=np.int32)

    with open(meta_path, 'r', encoding='utf-8') as f:
        for line in f:
            try:
                js = json.loads(line)
            except json.JSONDecodeError:
                continue
            asin = js.get('asin')
            if asin not in item2id:
                continue
            idx = item2id[asin]
            brand = str(js.get('brand', '')).strip()
            item_brand[idx] = brand2id.get(brand, 0)
            item_price[idx] = bucketize_price(js.get('price', ''), price_buckets)
            title_tokens = tokenize_text(js.get('title', ''))[:max_title_len]
            title_ids = [word2id.get(t, 0) for t in title_tokens]
            if len(title_ids) < max_title_len:
                title_ids += [0] * (max_title_len - len(title_ids))
            item_title[idx] = title_ids
            cats = js.get('category', [])
            if isinstance(cats, list):
                cat_ids = [cat2id.get(c, 0) for c in cats if c in cat2id][:max_cat_len]
            else:
                cat_ids = []
            if len(cat_ids) < max_cat_len:
                cat_ids += [0] * (max_cat_len - len(cat_ids))
            item_cat[idx] = cat_ids
            main_cat = str(js.get('main_cat', '')).strip()
            item_main_cat[idx] = main_cat2id.get(main_cat, 0)

    meta_info = {
        'brand2id': brand2id,
        'word2id': word2id,
        'cat2id': cat2id,
        'main_cat2id': main_cat2id,
        'price_buckets': price_buckets,
        'max_title_len': max_title_len,
        'max_cat_len': max_cat_len
    }

    tables = {
        'item_brand': item_brand,
        'item_price': item_price,
        'item_title': item_title,
        'item_cat': item_cat,
        'item_main_cat': item_main_cat
    }

    return tables, meta_info
