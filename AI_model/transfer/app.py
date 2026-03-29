import os
import sys
import pickle
import numpy as np
import torch
import torch.nn as nn
from flask import Flask, request, jsonify
from flask_cors import CORS

# Add necessary paths for model and layers
BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.append(BASE_DIR)
sys.path.append(os.path.join(BASE_DIR, 'network_structure'))

from preprocessing.inputs import SparseFeat, DenseFeat, VarLenSparseFeat
from model.IntTower import IntTower

app = Flask(__name__)
CORS(app)

# Configuration
DEVICE = 'cuda' if torch.cuda.is_available() else 'cpu'
DATA_DIR = os.path.join(BASE_DIR, 'data', 'data_2', 'pet_data')
MODEL_PATH = os.path.join(BASE_DIR, 'complete_model', 'best_model.pt')
ITEM_VECTOR_PATH = os.path.join(BASE_DIR, 'data', 'data_2', 'item_vector_db.pt')

# Global variables to store model and data
model = None
vocab = None
encoders = None
item_embeddings = None
item_ids = None
item_id_to_asin = None
asin_to_id = None
asin_to_product_id = None
user_last_features = {}

def load_resources():
    global model, vocab, encoders, item_embeddings, item_ids, item_id_to_asin, asin_to_id, asin_to_product_id
    
    print(f"Loading resources on {DEVICE}...")
    
    # Load asin to product_id (40**) mapping
    mapping_path = os.path.join(BASE_DIR, 'data', 'asin_to_id_mapping.json')
    import json
    with open(mapping_path, 'r') as f:
        asin_to_product_id = json.load(f)
    
    # 1. Load encoders and vocab
    with open(os.path.join(DATA_DIR, 'encoders.pkl'), 'rb') as f:
        encoders = pickle.load(f)
    with open(os.path.join(DATA_DIR, 'vocab.pkl'), 'rb') as f:
        vocab = pickle.load(f)
    
    asin_to_id = vocab['item2id']
    item_id_to_asin = {v: k for k, v in asin_to_id.items()}
    meta_info = vocab['meta_info']
    max_len = vocab['hist_max_len']
    
    # 2. Reconstruct Feature Columns (must match build_item_vector_db.py)
    embedding_dim = 32
    user_sparse_cols = ['reviewerID', 'verified_purchase']
    item_sparse_cols = ['asin', 'brand_id', 'main_cat_id', 'price_bucket']
    
    feature_nunique = {
        'reviewerID': len(encoders['reviewerID'].classes_) + 1,
        'verified_purchase': 2,
        'asin': len(encoders['asin'].classes_) + 1,
        'brand_id': len(meta_info['brand2id']) + 1,
        'main_cat_id': len(meta_info['main_cat2id']) + 1,
        'price_bucket': len(meta_info['price_buckets']) + 2
    }
    
    user_feature_columns = [SparseFeat(feat, feature_nunique[feat], embedding_dim=embedding_dim)
                            for feat in user_sparse_cols]
    item_feature_columns = [SparseFeat(feat, feature_nunique[feat], embedding_dim=embedding_dim)
                            for feat in item_sparse_cols]
    
    user_varlen_feature_columns = [VarLenSparseFeat(SparseFeat('hist_asin', vocabulary_size=len(asin_to_id) + 1,
                                                               embedding_dim=embedding_dim),
                                                    maxlen=max_len, combiner='mean', length_name=None)]
    item_varlen_feature_columns = [
        VarLenSparseFeat(SparseFeat('item_title', vocabulary_size=len(meta_info['word2id']) + 1,
                                    embedding_dim=embedding_dim),
                         maxlen=meta_info['max_title_len'], combiner='mean', length_name=None),
        VarLenSparseFeat(SparseFeat('item_category', vocabulary_size=len(meta_info['cat2id']) + 1,
                                    embedding_dim=embedding_dim),
                         maxlen=meta_info['max_cat_len'], combiner='mean', length_name=None)
    ]
    
    user_feature_columns += user_varlen_feature_columns
    item_feature_columns += item_varlen_feature_columns
    
    # 3. Initialize and Load Model
    hidden_units = (128, 64)
    user_head = 2
    item_head = 2
    model = IntTower(user_feature_columns, item_feature_columns, field_dim=embedding_dim, task='binary', 
                     device=DEVICE, dnn_hidden_units=hidden_units, user_head=user_head, item_head=item_head,
                     user_filed_size=len(user_feature_columns), item_filed_size=len(item_feature_columns))
    
    checkpoint = torch.load(MODEL_PATH, map_location=DEVICE, weights_only=False)
    if 'model_state_dict' in checkpoint:
        model.load_state_dict(checkpoint['model_state_dict'])
    else:
        model.load_state_dict(checkpoint)
    model.eval()
    
    # 4. Load Item Vector DB
    db_data = torch.load(ITEM_VECTOR_PATH, map_location=DEVICE, weights_only=False)
    item_embeddings = db_data['embeddings'] # [N, dim]
    item_ids = db_data['item_ids'] # [N]
    
    print("Resources loaded successfully.")

def pad_sequences(sequences, maxlen, padding='post', value=0):
    res = np.full((len(sequences), maxlen), value, dtype=np.int64)
    for i, seq in enumerate(sequences):
        trunc = seq[:maxlen]
        if padding == 'post':
            res[i, :len(trunc)] = trunc
        else:
            res[i, -len(trunc):] = trunc
    return res

def get_user_embedding(user_data):
    # user_data: dict with 'reviewerID', 'hist_asin' (list of asins)
    reviewer_asin = user_data.get('reviewerID', 'unknown')
    # Use LabelEncoder if exists, else 0
    try:
        reviewer_id = encoders['reviewerID'].transform([reviewer_asin])[0] + 1
    except Exception as e:
        # Silenced for production-like feel, but keeping in stderr
        reviewer_id = 0
        
    hist_asins = user_data.get('hist_asin', [])
    hist_ids = []
    for a in hist_asins:
        if a in asin_to_id:
            hist_ids.append(asin_to_id[a])
            
    hist_var_feature = pad_sequences([hist_ids], maxlen=vocab['hist_max_len'])[0]
    
    # Construct model input dict for user tower
    # We need dummy item features to pass through the full model forward or use internal user tower
    # But IntTower.forward is easier.
    
    # Construct X based on model.feature_index
    x_dict = {
        'reviewerID': torch.tensor([reviewer_id]).to(DEVICE),
        'verified_purchase': torch.tensor([0]).to(DEVICE), # Default 0 as requested
        'hist_asin': torch.tensor([hist_var_feature]).to(DEVICE),
        # Dummy item features
        'asin': torch.tensor([0]).to(DEVICE),
        'brand_id': torch.tensor([0]).to(DEVICE),
        'main_cat_id': torch.tensor([0]).to(DEVICE),
        'price_bucket': torch.tensor([0]).to(DEVICE),
        'item_title': torch.zeros((1, vocab['meta_info']['max_title_len']), dtype=torch.long).to(DEVICE),
        'item_category': torch.zeros((1, vocab['meta_info']['max_cat_len']), dtype=torch.long).to(DEVICE),
    }
    
    x_list = []
    sorted_features = sorted(model.feature_index.items(), key=lambda x: x[1][0])
    for feat_name, (start, end) in sorted_features:
        feat_data = x_dict[feat_name]
        if feat_data.dim() == 1:
            feat_data = feat_data.unsqueeze(1)
        x_list.append(feat_data)
    X = torch.cat(x_list, dim=1)
    
    with torch.no_grad():
        _, user_emb, _ = model(X)
        
    return user_emb

@app.route('/health', methods=['GET'])
def health():
    return jsonify({"status": "ok", "device": DEVICE, "model_loaded": model is not None})

@app.route('/rank', methods=['POST'])
def rank():
    global user_last_features
    try:
        data = request.json
        user_id = data.get('user_id')
        features = data.get('features', {})
        
        # MANDATORY LOG: Both terminal AND file (debug_sync.log)
        import json
        import sys
        import os
        log_msg = f"\n{'!'*50}\n[AI SERVER] RECEIVED REQUEST FOR USER {user_id}\nFEATURES: {json.dumps(features, indent=4)}\n{'!'*50}\n"
        
        # 1. Print to Terminal
        sys.stderr.write(log_msg)
        sys.stderr.flush()
        
        # 2. Write to File (D:\two_tower_in_trae\debug_sync.log)
        try:
            with open(os.path.join(BASE_DIR, '..', 'debug_sync.log'), 'a') as f:
                f.write(log_msg)
        except: pass
        
        if not user_id:
            return jsonify({"error": "Missing user_id"}), 400
        
        # Check cache
        is_changed = True
        if user_id in user_last_features:
            cached = user_last_features[user_id]
            if cached.get('reviewerID') == features.get('reviewerID') and \
               cached.get('hist_asin') == features.get('hist_asin'):
                is_changed = False
        
        if not is_changed and 'last_ranking' in user_last_features[user_id]:
            print(f"[AI-CACHE] Returning cached ranking for user {user_id}", file=sys.stderr)
            sys.stderr.flush()
            return jsonify({
                "item_ids": user_last_features[user_id]['last_ranking'],
                "asin_list": user_last_features[user_id].get('last_asin_list', []),
                "asin_sim_list": user_last_features[user_id].get('last_asin_sim_list', []),
                "raw_asin_list": user_last_features[user_id].get('last_raw_asin_list', [])
            })

        print(f"[AI-COMPUTE] Computing new ranking for user {user_id}...", file=sys.stderr)
        sys.stderr.flush()
        
        # Compute ranking
        user_emb = get_user_embedding(features)
        # scores: [1, num_items]
        scores = torch.matmul(user_emb, item_embeddings.t()).squeeze(0)
        
        # Sort indices by score descending
        sorted_indices = torch.argsort(scores, descending=True).cpu().numpy()
        
        # Get top ASINs (item_ids in DB are already ASINs)
        top_asins = [item_ids[idx] for idx in sorted_indices]
        
        # Map to product IDs (40**)
        sorted_product_ids = []
        for asin in top_asins:
            if asin in asin_to_product_id:
                sorted_product_ids.append(asin_to_product_id[asin])
        id_score_map = {}
        for idx in sorted_indices:
            asin = item_ids[idx]
            product_id = asin_to_product_id.get(asin)
            if product_id:
                id_score_map[product_id] = float(scores[idx])
        asin_sim_list = [f"{pid}: {id_score_map[pid]:.6f}" for pid in sorted_product_ids if pid in id_score_map]
        
        # Cache result
        if user_id not in user_last_features:
            user_last_features[user_id] = {}
        user_last_features[user_id].update(features)
        user_last_features[user_id]['last_ranking'] = sorted_product_ids
        user_last_features[user_id]['last_asin_list'] = sorted_product_ids
        user_last_features[user_id]['last_asin_sim_list'] = asin_sim_list
        user_last_features[user_id]['last_raw_asin_list'] = top_asins
        
        return jsonify({
            "item_ids": sorted_product_ids,
            "asin_list": sorted_product_ids,
            "asin_sim_list": asin_sim_list,
            "raw_asin_list": top_asins
        })
    except Exception as e:
        import traceback
        import sys
        print(f"\n[AI-CRITICAL-ERROR] Exception during ranking:", file=sys.stderr)
        traceback.print_exc(file=sys.stderr)
        sys.stderr.flush()
        return jsonify({"error": str(e), "traceback": traceback.format_exc()}), 500

if __name__ == '__main__':
    try:
        print("AI Server: Initializing resources...", file=sys.stderr)
        sys.stderr.flush()
        load_resources()
        print("\n" + "="*50, file=sys.stderr)
        print("AI SERVER IS READY AND LISTENING ON http://127.0.0.1:5005", file=sys.stderr)
        print("="*50 + "\n", file=sys.stderr)
        sys.stderr.flush()
        app.run(host='127.0.0.1', port=5005, debug=False)
    except Exception as e:
        print(f"\nFATAL STARTUP ERROR: {e}", file=sys.stderr)
        import traceback
        traceback.print_exc(file=sys.stderr)
        sys.stderr.flush()
        # Keep window open if possible or wait
        import time
        time.sleep(30)
