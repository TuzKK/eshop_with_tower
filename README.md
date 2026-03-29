# Two Tower Recommendation Demo

## 项目结构
- `web/`：Django 后端 + 前端页面
- `AI_model/`：Two-Tower 推理服务与向量库
- `script/`：一键启动脚本与依赖文件

## 环境准备
建议使用 Conda 并创建两个环境：
- `tower`：用于 AI 推理
- `shop`：用于 Django 服务

安装依赖：

```bash
conda activate tower
pip install -r script/AI_requirement.txt
```

```bash
conda activate shop
pip install -r script/shop_requirement.txt
```

## 一键启动（推荐）
在项目根目录执行：

```bash
script\run_all.bat
```

启动后会自动拉起两个窗口：
- AI 服务：`http://127.0.0.1:5005`
- Web 服务：`http://127.0.0.1:8001`

## 手动启动（可选）
AI 端：

```bash
conda run -n tower python AI_model/transfer/app.py
```

Web 端：

```bash
conda run -n shop python web/manage.py runserver 127.0.0.1:8001
```

## 账号信息
测试账号见：
- `script/user_info.txt`

## 数据与排序说明
- AI 每 5 秒接收一次用户特征并返回排序结果
- 前端根据返回的 `item_ids`（40**）重排商品展示
- 调试时可查看 Django/AI 终端日志确认排序是否一致
