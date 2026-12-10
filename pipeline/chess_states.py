"""Validate a PGN and write every board state, with a stable id for each physical piece.

    python chess_states.py GAME.pgn OUT.json

The ids (for example "w_N_g1" = the white knight that started on g1) let a 3D scene move the same object all game,
so pieces never swap, duplicate or vanish between cuts. Captures, castling, en passant and promotion are explicit.
"""
import json
import sys
from pathlib import Path

import chess
import chess.pgn

NAMES = {chess.PAWN: "P", chess.KNIGHT: "N", chess.BISHOP: "B", chess.ROOK: "R", chess.QUEEN: "Q", chess.KING: "K"}


def start_ids(board):
    ids = {}
    for sq, pc in board.piece_map().items():
        ids[sq] = f"{'w' if pc.color else 'b'}_{NAMES[pc.piece_type]}_{chess.square_name(sq)}"
    return ids


def placement(board, ids):
    return {ids[sq]: {"square": chess.square_name(sq), "type": NAMES[pc.piece_type],
                      "color": "w" if pc.color else "b"}
            for sq, pc in board.piece_map().items()}


def main(pgn_path, out_path):
    text = Path(pgn_path).read_text(encoding="utf-8")
    game = chess.pgn.read_game(__import__("io").StringIO(text))
    if game is None:
        raise SystemExit("no game found")
    if game.errors:
        raise SystemExit("PGN errors: " + "; ".join(str(e) for e in game.errors))
    board = game.board()
    ids = start_ids(board)
    plies, positions = [], [{"ply": 0, "fen": board.fen(), "pieces": placement(board, ids)}]
    for n, move in enumerate(game.mainline_moves(), start=1):
        if move not in board.legal_moves:
            raise SystemExit(f"illegal move at ply {n}: {move}")
        san = board.san(move)
        mover = ids[move.from_square]
        p = {"ply": n, "moveNumber": board.fullmove_number, "color": "w" if board.turn else "b", "san": san,
             "uci": move.uci(), "from": chess.square_name(move.from_square), "to": chess.square_name(move.to_square),
             "piece": mover, "captured": None, "capturedOn": None, "rook": None, "promotion": None}
        if board.is_capture(move):
            cap_sq = move.to_square
            if board.is_en_passant(move):
                cap_sq = move.to_square + (-8 if board.turn else 8)
            p["captured"], p["capturedOn"] = ids[cap_sq], chess.square_name(cap_sq)
            del ids[cap_sq]
        if board.is_castling(move):
            kingside = board.is_kingside_castling(move)
            rank = "1" if board.turn else "8"
            rf, rt = ("h" + rank, "f" + rank) if kingside else ("a" + rank, "d" + rank)
            p["rook"] = {"piece": ids[chess.parse_square(rf)], "from": rf, "to": rt}
        board.push(move)
        # rebuild the square -> id map after the move
        del ids[move.from_square]
        ids[move.to_square] = mover
        if p["rook"]:
            rid = ids.pop(chess.parse_square(p["rook"]["from"]))
            ids[chess.parse_square(p["rook"]["to"])] = rid
        if move.promotion:
            p["promotion"] = NAMES[move.promotion]
        p["check"], p["mate"] = board.is_check(), board.is_checkmate()
        p["fen"] = board.fen()
        plies.append(p)
        positions.append({"ply": n, "fen": board.fen(), "pieces": placement(board, ids)})
        assert len(ids) == len(board.piece_map()), f"id map out of sync at ply {n}"
    out = {"headers": dict(game.headers), "plies": plies, "positions": positions,
           "finalFen": board.fen(), "result": game.headers.get("Result", "*"),
           "outcome": str(board.outcome()) if board.outcome() else "no mate on the board (resignation)"}
    Path(out_path).write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"{len(plies)} half-moves, all legal. Result {out['result']}; {out['outcome']}")
    for p in plies:
        if p["captured"] or p["rook"] or p["check"]:
            extra = []
            if p["captured"]:
                extra.append(f"takes {p['captured']}")
            if p["rook"]:
                extra.append(f"rook {p['rook']['from']}-{p['rook']['to']}")
            if p["check"]:
                extra.append("check")
            print(f"  {p['moveNumber']}{'.' if p['color'] == 'w' else '...'} {p['san']:7s} {p['piece']:9s} {', '.join(extra)}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
